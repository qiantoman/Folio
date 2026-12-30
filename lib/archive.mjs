import {crc32,inflateRawSync} from 'node:zlib';
import {FriendlyError} from './state.mjs';

export const maxArchive=16*1024*1024;
// Both the local picker and the public download use the same streaming bound.
export async function archiveBytes(stream,length){
  const tooLarge='源码 ZIP 超过 16 MB，请改用仓库链接或导入单个文件。';
  if(Number(length)>maxArchive){
    stream?.cancel?.().catch(()=>{});
    throw new FriendlyError(tooLarge);
  }
  if(!stream)throw new FriendlyError('没有收到源码压缩包。');
  let size=0;
  const parts=[];
  for await(const chunk of stream){
    size+=chunk.byteLength;
    if(size>maxArchive)throw new FriendlyError(tooLarge);
    parts.push(chunk);
  }
  return Buffer.concat(parts,size);
}

const maxFile=350000;
const utf8=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const invalid=()=>new FriendlyError('GitHub 源码压缩包损坏或格式不受支持。');
function ensure(ok){if(!ok)throw invalid();}

// Read only single-disk ZIP32 snapshots. All names are inert, exact map keys.
// No path is extracted and no payload is inflated until the caller selects it.
export function openArchive(buffer){
  try{
    ensure(Buffer.isBuffer(buffer)&&buffer.length>=22&&buffer.length<=maxArchive);
    const u16=i=>buffer.readUInt16LE(i),u32=i=>buffer.readUInt32LE(i);
    let end=buffer.length-22;
    const first=Math.max(0,end-65535);
    while(end>=first&&(u32(end)!==0x06054b50||end+22+u16(end+20)!==buffer.length))end--;
    ensure(end>=first&&u32(end+4)===0);
    const count=u16(end+10),central=u32(end+16);
    ensure(count>0&&count<65535&&count===u16(end+8)&&central+u32(end+12)===end);
    const comment=buffer.toString('latin1',end+22);
    const revision=/^[a-fA-F0-9]{40}$/.test(comment)?comment.toLowerCase():'';

    // Alternate names, ZIP64, AES and Unix link metadata aren't part of
    // GitHub's format. Accept timestamps and other non-structural metadata.
    function extras(i,n){
      const stop=i+n;
      while(i<stop){
        ensure(i+4<=stop&&![1,0x000d,0x756e,0x7075,0x9901].includes(u16(i)));
        i+=4+u16(i+2);
      }
      ensure(i===stop);
    }
    const tree=[],files=new Map(),names=new Map(),ranges=[];
    let root,p=central;
    for(let i=0;i<count;i++){
      ensure(p+46<=end&&u32(p)===0x02014b50&&u16(p+34)===0);
      const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),packed=u32(p+20),size=u32(p+24);
      const n=u16(p+28),extra=u16(p+30),next=p+46+n+extra+u16(p+32);
      ensure(n&&n<=1024&&next<=end&&size!==0xffffffff);
      ensure((method===8||method===0&&size===packed)&&!(flags&~0x080e));
      const raw=buffer.subarray(p+46,p+46+n),name=utf8.decode(raw);
      extras(p+46+n,extra);
      const directory=name.endsWith('/'),key=directory?name.slice(0,-1):name;
      const parts=key.split('/');
      ensure(parts.length<=96&&!parts.some(s=>!s||s==='.'||s==='..'));
      ensure(!/[\x00-\x1f\x7f\\:\u202a-\u202e\u2066-\u2069]/.test(name));
      root??=parts[0];
      ensure(root===parts[0]&&(directory||parts.length>1)&&!names.has(key));
      names.set(key,directory);
      const attrs=u32(p+38),mode=attrs>>>16,type=mode&0o170000;
      if(directory)ensure(!size&&(!type||type===0o040000));
      else ensure(type!==0o040000&&!(attrs&0x10));

      // The local header must describe the very same file. Validate even
      // ignored entries so they cannot hide a second interpretation.
      const local=u32(p+42);
      ensure(local+30<=central&&u32(local)===0x04034b50&&u16(local+6)===flags&&u16(local+8)===method);
      const localExtra=u16(local+28),start=local+30+n+localExtra;
      let stop=start+packed;
      ensure(stop<=central&&u16(local+26)===n&&raw.equals(buffer.subarray(local+30,local+30+n)));
      extras(local+30+n,localExtra);
      const matches=at=>u32(at)===crc&&u32(at+4)===packed&&u32(at+8)===size;
      if(flags&8){
        ensure(matches(local+14)||(!u32(local+14)&&!u32(local+18)&&!u32(local+22)));
        if(u32(stop)===0x08074b50)stop+=4;
        ensure(stop+12<=central&&matches(stop));stop+=12;
      }else ensure(matches(local+14));
      ranges.push({local,stop});
      // Inspect Unix type bits even when "made by" claims a DOS host.
      if(!directory&&(!type||type===0o100000)&&!(attrs&8)&&size<=maxFile){
        const path=key.slice(root.length+1);
        files.set(path,{method,crc,packed,size,start});
        tree.push({path,mode:mode&0o111?'100755':'100644',type:'blob',size});
      }
      p=next;
    }
    ensure(p===end);
    let cursor=0;
    for(const {local,stop} of ranges.sort((a,b)=>a.local-b.local)){
      ensure(local===cursor);cursor=stop;
    }
    ensure(cursor===central);
    for(const key of names.keys()){
      for(let slash=key.indexOf('/');slash>=0;slash=key.indexOf('/',slash+1)){
        ensure(names.get(key.slice(0,slash))!==false);
      }
    }

    function read(path){
      const entry=files.get(path);
      if(!entry)throw new FriendlyError('源码压缩包中没有可读取的对应文件。');
      try{
        const {start,packed,size,method,crc}=entry;
        let data=buffer.subarray(start,start+packed);
        if(method===8){
          const result=inflateRawSync(data,{maxOutputLength:Math.max(1,size),info:true});
          ensure(result.engine.bytesWritten===packed);
          data=result.buffer;
        }
        ensure(data.length===size&&crc32(data)===crc);
        return utf8.decode(data);
      }catch{throw new FriendlyError('源码文件损坏或不是 UTF-8 文本。');}
    }
    return {tree,revision,read};
  }catch{throw invalid();}
}
