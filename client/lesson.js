'use strict';

// Self-contained illustrated lesson with a parallel text transcript.
const Lesson=(()=>{
  const values=[2,4,7,10,13,18,21];
  const pages=[
    '二分查找的前提\n输入按升序排列。每次检查中间元素，只保留目标值可能出现的一半。\n要找 13，先比较中间值 10。下标 0 到 3 的数都小于 13，只需继续查找下标 4 到 6。',
    '一次查找\n有序数组 [2, 4, 7, 10, 13, 18, 21]，下标从 0 开始。目标是 13。\n先比较 10，再比较 18，最后命中 13。三次比较前，候选区间依次为 [0, 6]、[4, 6]、[4, 4]。',
    '如何移动边界\n闭区间 [left, right]。mid = left + ⌊(right − left) / 2⌋。目标大于中间值时令 left = mid + 1，目标较小时令 right = mid − 1。相等时返回下标 mid。',
    '复杂度与停止条件\n时间复杂度 O(log n)。left > right 时搜索区间为空，查找失败。\n对 n ≥ 1，最多比较 ⌊log₂ n⌋ + 1 次。元素数量为 1、2、4、8、16 时，最多分别比较 1、2、3、4、5 次。'
  ];
  const samples={
    summary:String.raw`## 把查找范围不断减半
二分查找依赖**有序性**。找 13 时，图中 10 左边的数都不超过 10。一次比较，就能排除包括 10 在内的四个位置。[[P1]]

## 跟着 13 走一遍
下标从 0 开始。深绿格是本轮比较的数，黄色格是最后命中的位置。[[P2]]

| 轮次 | 候选下标 | 中间值 | 下一步 |
| --- | --- | --- | --- |
| 1 | 0 到 6 | 10 | 向右找 |
| 2 | 4 到 6 | 18 | 向左找 |
| 3 | 4 到 4 | 13 | 返回下标 4 |

## 容易写错的地方
闭区间的中点向下取整，更新边界时要排除已经检查过的中点。[[P3]]

$$
m = l + \left\lfloor\frac{r-l}{2}\right\rfloor
$$

> 第三轮 $l=r=4$，还剩一个候选位置。如果写成 $l<r$ 才继续，就会漏掉 13。[[P2]]

## 从图上读出复杂度
数组长度从 8 翻倍到 16，最多比较次数只从 4 增至 5。时间复杂度为 $O(\log n)$。[[P4]]`,
    review:String.raw`## 考前必会
- **先看顺序**。若输入无序，中点右边也可能出现比中点小的数。[[P1]]
- **手算三轮**。在纸上依次写下 10、18、13，并说明每轮为什么能排除一段位置。[[P2]]
- **闭区间包含两端**。中点为 $m$，目标为 $x$。[[P3]]

| 判断 | 操作 |
| --- | --- |
| $x > a_m$ | $l = m+1$ |
| $x < a_m$ | $r = m-1$ |
| $x = a_m$ | 返回 $m$ |

## 自查
为什么 $l=r$ 时还需要比较一次？如果有 16 个元素，最多检查几个中点？[[P4]]

> 还剩一个候选位置。对长度 $n\ge 1$，最多比较 $\lfloor\log_2 n\rfloor+1$ 次，代入 16 得 5 次。[[P4]]`,
    quiz:String.raw`## 先独立作答
1. 在数组 $[2,4,7,10,13,18,21]$ 中找 13，依次比较哪些数？返回哪个下标？[[P2]]
2. 如果目标小于中间值，闭区间的右边界如何更新？为什么？[[P3]]
3. 在同一数组中找 12，哪一次比较之后可以确认目标不存在？[[P2]][[P4]]
4. 数组从 16 个元素扩大到 32 个，最多比较次数会增加多少？[[P4]]

## 参考答案
1. **10、18、13**。下标从 0 开始，返回 4。[[P2]]
2. **$r=m-1$**。中点已经检查过，它和右边的数都比目标大。[[P3]]
3. **第三次**。先看 10，再看 18，最后看 13。此时 $l=4$、$r=3$，区间为空。[[P2]][[P4]]
4. **增加一次**。$\lfloor\log_2 32\rfloor+1=6$，原来最多比较 5 次。[[P4]]`,
    explain:String.raw`## 为什么能丢掉一半？
先用手遮住第 1 页中间格右边的数字。只看 10 和它左边的数，你能确定这四格里没有 13 吗？[[P1]]

**能。** 因为数组有序，这四个数都不超过 10。再看剩下的 13、18、21。新的中间值是 18，它和右边的 21 都大于目标，于是只剩下 13。[[P2]]

## 最后一个位置也要检查
这时左右边界都是 4，闭区间的长度为 $4-4+1=1$。检查下标 4，恰好命中。只有当 $l>r$ 时，才可以断定没有找到。[[P3]][[P4]]`,
    translate:String.raw`## Binary search
The array must be sorted in ascending order. Check the middle element and discard the half that cannot contain the target. [[P1]]

## Finding 13
In $[2,4,7,10,13,18,21]$, compare 10, then 18, then 13. The answer is index 4, counting from zero. [[P2]]

## Updating the bounds
For an inclusive interval $[l,r]$, let $m=l+\lfloor(r-l)/2\rfloor$. If the target is larger than the middle value, set $l=m+1$. If it is smaller, set $r=m-1$. Otherwise, return $m$. [[P3]]

## When to stop
If $l>r$, no candidates remain. Doubling the array length adds one comparison in the worst case. The time complexity is $O(\log n)$. [[P4]]`
  };
  const visual=n=>[
    String.raw`## 从深绿色的 10 开始看
上面的小数字是下标，格子里是元素。下标 3 对应的值是 10。[[P1]]

因为数组按升序排列，左边三个数与中点满足 $2<4<7<10<13$。灰色括号下的四个位置全部排除，绿色括号下的三个位置留下。[[P1]]

> 换成查找 7，应该保留哪几个位置？答案是下标 0 到 2。[[P1]]`,
    String.raw`## 沿着三行读一次查找
看每行有颜色的格子，候选数量依次是 **7、3、1**。[[P2]]

| 轮次 | 中点下标 | 比较结果 |
| --- | --- | --- |
| 1 | 3 | $13>10$，保留下标 4 到 6 |
| 2 | 5 | $13<18$，只留下标 4 |
| 3 | 4 | $13=13$，命中黄色格 |

最后返回下标 4。即使只剩一个位置，仍要做最后一次比较。[[P2]]`,
    String.raw`## 读懂中点公式
把左边界记为 $l$，右边界记为 $r$。先算距离，除以 2 并向下取整，再从左端走这么多步。[[P3]]

$$
m=l+\left\lfloor\frac{r-l}{2}\right\rfloor
$$

## 下面三列怎么选
目标小于中间值就向左找，大于中间值就向右找。只有正好相等才能返回下标。两侧的 $-1$ 和 $+1$ 都是为了跳过已比较的中点。[[P3]]`,
    String.raw`## 阶梯图为什么一段一段往上跳？
横轴是元素个数，纵轴是最坏情况下的比较次数。图上的每一级台阶对应相同的比较次数。[[P4]]

$$
C(n)=\lfloor\log_2 n\rfloor+1,\quad n\ge1
$$

例如 $8\le n<16$ 时，最多都要比较 4 次。到 $n=16$ 时才升到 5 次。[[P4]]

> 这条线描述的是最坏情况。即使有 16 个数，恰好命中第一个中点也只需比较一次。[[P4]]`
  ][n-1];

  const ink='#102f2b',leaf='#096c56',soft='#d6f1e6',paper='#fbfbf7',muted='#526b66';
  const yellow='#ffcf65',subtle='#e8ece8',white='#ffffff';
  const font='Arial, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';
  function draw(canvas,n){
    if(!Number.isInteger(n)||n<1||n>pages.length)throw RangeError('课件示例页码无效。');
    canvas.width=1600;canvas.height=900;
    const ctx=canvas.getContext('2d');
    ctx.textBaseline='middle';ctx.lineCap='round';ctx.lineJoin='round';
    function label(text,x,y,size,color=ink,weight=500,align='left'){
      ctx.font=weight+' '+size+'px '+font;
      ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(String(text),x,y);
    }
    const center=(text,x,y,size,color=ink,weight=700)=>label(text,x,y,size,color,weight,'center');
    function box(x,y,w,h,color,radius=0){
      ctx.fillStyle=color;
      if(!radius){ctx.fillRect(x,y,w,h);return;}
      ctx.beginPath();ctx.roundRect(x,y,w,h,radius);ctx.fill();
    }
    function line(points,color=leaf,width=4){
      ctx.strokeStyle=color;ctx.lineWidth=width;ctx.beginPath();
      points.forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.stroke();
    }
    function point(x,y,r,color){
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
    }
    function caption(text){
      box(80,750,1440,92,ink,16);
      box(112,779,8,34,yellow,3);
      label(text,146,795,37,white,600);
    }
    function cells(y,left,right,mid,start,step,height,found=false){
      values.forEach((v,i)=>{
        const x=start+i*step,on=i>=left&&i<=right,focus=i===mid;
        box(x,y,step-14,height,focus?(found?yellow:leaf):on?soft:subtle,14);
        center(v,x+(step-14)/2,y+height/2+2,height>110?66:49,
          focus&&!found?white:!on?muted:ink,focus?700:600);
      });
    }
    box(0,0,1600,900,paper);
    box(80,64,17,30,leaf,3);box(102,49,17,45,leaf,3);box(124,60,17,34,yellow,3);
    label('算法基础    /    二分查找',168,73,32,leaf,700);
    for(let i=0;i<4;i++)box(1172+i*54,69,44,10,i<n?leaf:'#d5e0d9',5);
    label('0'+n+' / 04',1520,74,32,muted,600,'right');
    label(pages[n-1].split('\n')[0],77,185,76,ink,700);
    if(n===1){
      label('在升序数组中找 13，第一次比较能排除哪些位置？',80,287,42,muted);
      const x=i=>180+i*206;
      values.forEach((_,i)=>center(i,x(i),392,32,muted,500));
      cells(436,4,6,3,84,206,139);
      for(const [a,b,color,title] of [[0,3,muted,'排除 4 个位置'],[4,6,leaf,'保留 3 个位置']]){
        line([[x(a)-88,605],[x(a)-88,623],[x(b)+88,623],[x(b)+88,605]],color,4);
        center(title,(x(a)+x(b))/2,678,38,color);
      }
      caption('中间值是 10。它和左侧的数都小于 13，下一轮只查右侧。');
    }else if(n===2){
      label('下标从 0 开始。每一轮都在剩余区间里重新取中点。',80,287,42,muted);
      values.forEach((_,i)=>center(i,368+i*116,369,31,muted,500));
      [[0,6,3,'13 > 10','向右'],[4,6,5,'13 < 18','向左'],[4,4,4,'13 = 13','命中']].forEach(([l,r,m,check,next],i)=>{
        const y=409+i*110;
        label('第 '+(i+1)+' 轮',82,y+45,39,ink,700);
        cells(y,l,r,m,317,116,90,i===2);
        label(check,1171,y+46,43,ink,600);
        label(next,1518,y+45,41,leaf,700,'right');
      });
      caption('候选位置从 7 个减到 3 个，再减到 1 个。第 3 轮返回下标 4。');
    }else if(n===3){
      label('在闭区间 [left, right] 内取中点，下标向下取整。',80,287,42,muted);
      box(80,355,1440,146,soft,18);
      center('mid  =  left  +  ⌊ (right − left) / 2 ⌋',800,430,61,leaf);
      [['目标较小','right = mid − 1'],['相等','返回 mid'],['目标较大','left = mid + 1']].forEach(([condition,action],i)=>{
        const x=315+485*i;
        center(condition,x,579,37,muted,600);
        if(i===1)box(x-155,624,310,77,yellow,12);
        center(action,x,665,48);
        if(i<2)line([[x+242,556],[x+242,693]],'#ccd7d1',3);
      });
      caption('中点已经检查过。未命中时，下一轮一定要跳过这个位置。');
    }else{
      label('元素数量翻倍，最坏情况下只多比较一次。',80,287,42,muted);
      const x=n=>160+(n-1)*54,y=t=>647-(t-1)*65;
      for(let t=1;t<=5;t++){
        line([[x(1),y(t)],[x(16),y(t)]],'#d4dfda',3);
        label(t,120,y(t),30,muted,500,'right');
      }
      const stairs=[[x(1),y(1)]];
      for(let i=1;i<=4;i++)stairs.push([x(2**i),y(i)],[x(2**i),y(i+1)]);
      line(stairs,leaf,8);
      for(const count of [1,2,4,8,16]){
        const px=x(count),py=y(Math.log2(count)+1);
        point(px,py,14,leaf);point(px,py,8,yellow);
        center(count,px,696,30,muted,600);
      }
      label('比较次数',82,343,29,muted);
      label('元素数 n',699,695,30,muted);
      box(1040,358,480,350,soft,20);
      center('最多比较次数',1280,422,38,leaf,600);
      center('⌊log₂ n⌋ + 1',1280,509,58,ink);
      line([[1102,571],[1458,571]],'#9fcebb',3);
      center('n ≥ 1     ·     O(log n)',1280,636,38,leaf,600);
      caption('当 left > right 时，区间里没有候选位置，查找失败。');
    }
    return canvas;
  }
  return {pages,samples,draw,visual};
})();
