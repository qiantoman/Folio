'use strict';

// Keep the server protocol and diagnostic values unchanged. Call only for
// system notices at display time, never for source text or model replies.
const Messages=(()=>{
  const labels={
    // Session, local storage and history
    '本机测试':'Local test',
    '请求超时。请检查网络或模型运行状态，然后重试。':'Request timed out. Check the network and model, then try again.',
    '已停止。':'Stopped.',
    '本机无法写入数据，请检查目录权限和磁盘空间。':'Cannot save data on this device. Check folder permissions and free space.',
    '请求未完成。请检查连接，或重新打开工作台后再试。':'Request failed. Check the connection or reopen Folio and try again.',
    'Folio 已在运行。请返回原来的窗口，或先结束原来的进程。':'Folio is already running. Return to the original window or quit the other instance first.',
    '启动锁文件不可用，请检查 Folio 的数据目录。':'Cannot access the startup lock. Check the Folio data folder.',
    '服务器没有返回内容。':'The server returned an empty response.',
    '返回的数据过大，请改用较小的文件。':'The response is too large. Try a smaller file.',
    '服务返回了无法解析的数据。':'Could not read the response from the service.',
    '请先停止当前生成。':'Stop the current response first.',
    '有任务正在生成，请稍后再试。':'A response is in progress. Try again shortly.',
    '缺少任务编号。':'Missing task ID.',
    '结果过长，请分段处理。':'The response is too long. Split the material into sections.',
    '模型没有输出正文。可检查模型是否支持所选任务。':'The model returned no text. Check whether it supports this task.',
    '本次结果未能保存到历史记录，请先导出。':'Could not save this response to history. Export it before leaving.',
    '记录已删除。':'This history item has been deleted.',
    '没有找到这条阅读记录。':'Reading history item not found.',
    '阅读进度无效。':'Invalid reading progress.',
    '技能编号无效。':'Invalid skill ID.',
    '请输入 1 到 24 字的技能名称。':'Enter a skill name of 1–24 characters.',
    '请输入 1 到 16,000 字的技能说明。':'Enter skill instructions of 1–16,000 characters.',
    '技能不存在或已删除。':'This skill is no longer available.',
    '最多保存 30 个技能，请先删除不用的技能。':'You can save up to 30 skills. Delete an unused skill first.',
    '已有同名技能，请换个名称。':'A skill with this name already exists. Choose another name.',

    // Model selection and generation
    '请选择模型来源。':'Choose a model provider.',
    '请先选择模型。':'Choose a model first.',
    '当前账号或电脑没有这个模型。请在模型设置中刷新。':'This model is unavailable for your account or device. Refresh the list in model settings.',
    '未连接到 Ollama。请先在这台电脑打开 Ollama，再刷新模型列表。':'Cannot reach Ollama. Open Ollama on this device and refresh the model list.',
    '这里仅支持 Ollama 本地模型。':'Only local Ollama models are supported.',
    'Ollama 没有完成请求。请检查可用内存、模型和输入长度。':'Ollama could not complete the request. Check available memory, the model and the input length.',
    '本地模型连接中断，结果未保存。请重试。':'Lost connection to the local model. The response was not saved. Try again.',
    '暂时无法连接 OpenAI。请检查网络和登录状态。':'Cannot reach OpenAI. Check your connection and sign-in status.',
    'ChatGPT 用量或频率达到限制，暂时不能继续。请管理用量或稍后重试。':'ChatGPT usage or rate limit reached. Manage your usage or try again later.',
    'ChatGPT 授权失效，请重新连接。':'ChatGPT authorization expired. Reconnect your account.',
    'ChatGPT 未允许这次请求。请检查账号、工作区或所在地区是否支持。':'ChatGPT denied the request. Check eligibility for your account, workspace and region.',
    '当前模型不支持图片。请在「模型设置」中选择支持视觉输入的模型。':'This model cannot read images. Choose a vision model in model settings.',
    '当前模型不支持图片。请在「模型设置」中选择支持视觉输入的模型，或取消课件附图。':'This model cannot read images. Choose a vision model or turn off slide images.',
    '资料可能超出当前本地模型的上下文，请先减少附图或缩小页码范围。':'This may exceed the local model’s context limit. Attach fewer images or select fewer pages.',
    '资料可能超出当前本地模型的上下文，请先选取较短段落。':'This may exceed the local model’s context limit. Select a shorter passage.',
    '资料超出了该模型的上下文限制，请先缩短原文。':'The material exceeds this model’s context limit. Shorten the input.',
    '模型没有返回数据。':'The model returned no data.',
    '模型返回的单条消息过长。':'One message from the model exceeded the size limit.',
    '模型输出达到上限，请缩短输入或分段处理。':'The model reached its output limit. Shorten the input or split it into sections.',
    '模型连接中断，结果未保存。请重试。':'Lost connection to the model. The response was not saved. Try again.',

    // Material, attachments and conversations
    '请选择操作和语言。':'Choose an action and output language.',
    '资料信息有误。':'Invalid material details.',
    '请先导入资料。':'Import material first.',
    '请选择 60,000 字以内的原文。':'Select up to 60,000 characters.',
    '本次资料超过 60,000 字，请选取一部分再处理。':'This material exceeds 60,000 characters. Select a shorter section.',
    '对话内容格式有误。':'Invalid conversation format.',
    '请填写不超过 2,400 字的追问。':'Enter a follow-up of up to 2,400 characters.',
    '对话较长，请使用原资料重新开始。':'This conversation is too long. Start again with the original material.',
    '请重新导入一张有效的照片。':'Import a valid photo and try again.',
    '处理后的照片过大，请裁剪后重试。':'The processed image is too large. Crop it and try again.',
    '照片内容不完整。':'The image data is incomplete.',
    'PNG 文件已损坏。':'The PNG file is damaged.',
    'JPEG 文件已损坏。':'The JPEG file is damaged.',
    '请导入带有原始页码的 PPTX 或 PDF 课件。':'Import a PPTX or PDF with its original page numbers.',
    '请选择有效的课件学习方式。':'Choose a valid study mode.',
    '「图解本页」需要一张课件页面图片，请导入原文件并使用支持视觉输入的模型。':'To explain this page, import the original slide deck and choose a vision model.',
    '一次最多附带 6 张课件图片。':'Attach up to 6 page images at a time.',
    '仅可为选中的 PPTX 或 PDF 页面附图。':'Only selected PPTX or PDF pages can be attached as images.',
    '课件页码重复，请重新导入。':'Duplicate page numbers. Import the file again.',
    '课件附图页码必须在选段内，且不能重复。':'Each image must refer to a different page in your selection.',
    '课件附图必须是 JPEG 图片。':'Page images must be JPEGs.',
    '课件图片总大小超出限制，请减少附图页数。':'The page images exceed the size limit. Attach fewer pages.',

    // GitHub and ZIP import
    '请输入公开仓库的首页，例如 https://github.com/owner/repo':'Enter a public repository URL such as https://github.com/owner/repo',
    '仓库名称无效。':'Invalid repository name.',
    '无法读取这个仓库的目录。':'Cannot read this repository’s file list.',
    '文件为空、不是 UTF-8 文本或只包含 Git LFS 指针。':'The file is empty, uses a different encoding or contains only a Git LFS pointer. Choose a UTF-8 text file.',
    '文件可能包含私钥，已跳过。':'Skipped a file that may contain a private key.',
    '连不上 GitHub。请检查网络和仓库地址，或用文件、文本导入。':'Cannot reach GitHub. Check your connection and the repository URL, or import a file or text.',
    '找不到这个公开仓库或文件，请确认地址和访问权限。':'Public repository or file not found. Check the URL and permissions.',
    '找不到这个公开仓库，请核对地址和访问权限。':'Public repository not found. Check the URL and permissions.',
    '仓库版本无效，请重新导入。':'Invalid repository revision. Import it again.',
    '仓库版本已变化，请重新导入。':'The repository changed. Import it again.',
    '缺少该版本的文件标识，请重新导入仓库。':'Missing file ID for this revision. Import the repository again.',
    '源码包中没有可读取的源码或文档。':'The archive contains no readable code or documentation.',
    '仓库目录较大，仅展示部分可读文件。':'This repository is large. Only some readable files are shown.',
    '自动读取超时，已保留成功读取的文件。':'Import timed out. Files already loaded are still available.',
    '已优先读取入口和相关源码，其他文件可从目录打开。':'Loaded the entry point and related code first. Open other files from the file tree.',
    '暂未读到源代码。请从目录选择文件，或导入源码文本。':'No code loaded yet. Select files from the tree or import source text.',
    '不支持这个文件，请选其他源码或文档。':'Unsupported file. Choose another source file or document.',
    '原源码包已不在本机缓存中，请重新导入。':'The archive is no longer cached. Import it again.',
    '该文件不在可读的仓库目录中。':'This file is unavailable in the repository tree.',
    'GitHub 拒绝访问（HTTP 403）。请检查仓库是否公开，以及当前网络是否允许访问 GitHub。':'GitHub denied access (HTTP 403). Check whether the repository is public and your network allows GitHub.',
    '源码 ZIP 超过 16 MB，请改用仓库链接或导入单个文件。':'The ZIP exceeds 16 MB. Use the repository URL or import a single file.',
    '没有收到源码压缩包。':'No source archive received.',
    'GitHub 源码压缩包损坏或格式不受支持。':'This GitHub archive is damaged or uses an unsupported format.',
    '源码压缩包中没有可读取的对应文件。':'The requested file is unavailable in this archive.',
    '源码文件损坏或不是 UTF-8 文本。':'The source file is damaged or uses an encoding other than UTF-8.',
    '请输入不超过 300 字的模拟场景。':'Describe a scenario in up to 300 characters.',
    '模拟入口必须在选中的文件内。':'The starting point must be in a selected file.',
    '模拟锚点必须在选中的源码行内。':'The starting line must be within the selected code.',
    '仓库选段格式错误，请重新选择文件。':'Invalid source selection. Select the files again.',
    '智能阅读需要有效的 GitHub 源码选段。':'Select GitHub source code for guided reading.',
    '执行模拟需要有效的 GitHub 源码选段。':'Select GitHub source code to trace execution.',
    '自定义技能需要有效的 GitHub 选段。':'Select GitHub source code to run this skill.',

    // Connection and authentication
    '不允许连接此地址。':'Connections to this address are blocked.',
    '请求头无效。':'Invalid request headers.',
    '无法读取完整的 macOS 代理设置。请检查系统网络设置。':'Cannot read the macOS proxy configuration. Check your network settings.',
    '检测到 macOS 自动代理配置（PAC 或自动发现）。此启动方式无法解析，请使用 Electron 桌面模式。':'macOS uses an automatic proxy (PAC or auto-discovery). This mode cannot resolve it. Use the Electron desktop version.',
    '系统网络连接失败。请检查 macOS 网络与代理设置。':'Connection failed. Check macOS network and proxy settings.',
    'macOS 系统路由 · 未配置适用的代理':'macOS network · No matching proxy',
    'macOS 系统 HTTPS 代理':'macOS HTTPS proxy',
    'macOS 系统 SOCKS 代理':'macOS SOCKS proxy',
    'macOS 系统代理例外 · 直连':'macOS proxy exception · Direct connection',
    '跟随系统 · Electron 网络服务':'System settings · Electron network service',
    'Node.js 默认网络':'Default Node.js network',
    '本机服务不应重定向。':'Unexpected redirect from the local service.',
    '请求字段无效。':'Invalid request field.',
    '请求正文无效。':'Invalid request body.',
    '不允许外部请求发生重定向。':'External redirects are blocked.',
    '地址无效。':'Invalid address.',
    '登录未通过身份验证。请关闭登录页并重试。':'Could not verify your identity. Close the sign-in page and try again.',
    '登录已失效，请在模型设置中重新连接 ChatGPT。':'Your session expired. Reconnect ChatGPT in model settings.',
    '服务未接受 Folio 的应用注册或请求参数。请保留诊断信息，先不要重复登录。':'The service rejected the app registration or request parameters. Save the diagnostics before trying again.',
    '本次授权未允许所请求的权限。请核对授权范围和工作区限制。':'The requested permission was not granted. Check permissions and workspace restrictions.',
    '服务报告当前地区不受支持。请核对 OpenAI 支持的地区。若判断有误，请联系 OpenAI 支持。':'The service reports an unsupported region. Check OpenAI’s supported regions and contact support if this seems incorrect.',
    '当前账号、工作区或相关策略不允许共享套餐用量。请勿重复授权。':'Your account or workspace policy prevents sharing plan usage. Do not repeat authorization.',
    '授权未获同意或被拒绝。请核对你在浏览器里选择的账号和授权选项。':'Access was denied. Check the account and permissions you selected in the browser.',
    '请求太频繁，请稍后再试。':'Too many requests. Try again later.',
    '授权服务暂时不可用，请稍后再试。':'The authorization service is unavailable. Try again later.',
    '授权服务出现错误，请稍后再试。':'The authorization service returned an error. Try again later.',
    '收到网页形式的拒绝响应。请检查网络是否要求额外验证。':'The network returned an access denial page. Check whether it requires additional verification.',
    '请求被拒绝，无法确定原因。请复制下方诊断信息，先不要重复登录。':'The request was denied for an unknown reason. Copy the diagnostics below before trying again.',
    '请复制下方诊断信息。':'Copy the diagnostics below.',
    '这次授权码已失效。请从 Folio 重新发起一次登录。':'This authorization code expired. Start a new sign-in from Folio.',
    '登录已超时，请重试。':'Sign-in timed out. Try again.',
    '找不到之前的账号。':'Previous account not found.',
    '连接 OpenAI 登录服务失败，请检查网络。':'Cannot reach OpenAI sign-in. Check your connection.',
    '登录链接已过期或不匹配，请返回 Folio。':'This sign-in link expired or does not match. Return to Folio.',
    '登录已取消或未授权。':'Sign-in canceled or permission denied.',
    '本次登录已取消。':'Sign-in canceled.',
    '已连接 ChatGPT。':'Connected to ChatGPT.',
    '登录成功，但未授权套餐用量。请在模型设置里授权。':'Signed in. Grant permission to use your plan in model settings.',
    '请先登录 ChatGPT 并授权使用套餐额度。':'Sign in to ChatGPT and allow Folio to use your plan.',
    '套餐权限有变化，请重新授权。':'Plan permissions changed. Authorize again.',
    '账号不存在。':'Account not found.',
    '已退出 ChatGPT。':'Signed out of ChatGPT.',
    '本机已退出，远程撤销未确认。可在 ChatGPT 用量设置中断开连接。':'Signed out locally. Remote revocation is unconfirmed. You can disconnect Folio in ChatGPT usage settings.'
  };
  const diagnosticLabels={
    '换取登录凭证':'Token exchange','刷新登录凭证':'Token refresh','空响应':'Empty response',
    '非 JSON':'Non-JSON','响应未读完':'Incomplete response','未识别到错误码':'Unrecognized error code'
  };

  // Match complete known service templates only. Leave opaque details such as
  // diagnostic codes, request IDs, timestamps and HTTP status numbers intact.
  function local(text){
    if(!globalThis.FolioEnglish||typeof text!=='string')return text;
    if(Object.hasOwn(labels,text))return labels[text];
    const kept=' 已保留成功读取的文件。';
    if(text.endsWith(kept)){
      const notice=text.slice(0,-kept.length);
      if(notice.startsWith('GitHub ')&&Object.hasOwn(labels,notice))return labels[notice]+' Files already loaded are still available.';
    }
    let m=/^(换取登录凭证|刷新登录凭证)失败（HTTP (\d{3})）。(.+)$/.exec(text);
    if(m&&Object.hasOwn(labels,m[3]))return diagnosticLabels[m[1]]+' failed (HTTP '+m[2]+'). '+labels[m[3]];
    if(/^Folio [\w.+-]+ · (换取登录凭证|刷新登录凭证) · HTTP \d{3} · (?:JSON(?:\/error|\/detail)?|HTML|空响应|非 JSON|响应未读完) · (?:[a-z_0-9]+|未识别到错误码)(?: · request_id=(?:req_)?[a-f0-9-]{32,36})?$/i.test(text)){
      return text.split(' · ').map(x=>Object.hasOwn(diagnosticLabels,x)?diagnosticLabels[x]:x).join(' · ');
    }
    m=/^本地数据文件无法读取，请先备份 (accounts|history|skills|preferences)\.json。$/.exec(text);
    if(m)return 'Cannot read local data. Back up '+m[1]+'.json first.';
    m=/^ChatGPT 没有完成请求(?:（HTTP (\d{3})）)?。请尝试其他可用模型或缩短输入。$/.exec(text);
    if(m)return 'ChatGPT could not complete the request'+(m[1]?' (HTTP '+m[1]+')':'')+'. Try another model or shorten the input.';
    m=/^Ollama 请求失败（HTTP (\d{3})）。请刷新本地模型或缩短材料。$/.exec(text);
    if(m)return 'Ollama request failed (HTTP '+m[1]+'). Refresh the model list or shorten the input.';
    m=/^模型未能读取(照片|课件图片)。请切换到支持图片的模型，或减少图片大小和数量。$/.exec(text);
    if(m)return 'The model could not read '+(m[1]==='照片'?'the photo':'the slide images')+'. Choose a vision model or send fewer or smaller images.';
    m=/^GitHub 暂时无法返回内容（HTTP (\d{3})）。$/.exec(text);
    if(m)return 'GitHub could not return content (HTTP '+m[1]+').';
    m=/^GitHub 访问次数受限。请在本地时间 (\d{1,2}:\d{2}:\d{2}) 后重试（还需 (\d{1,5}) 秒），或在 GitHub 页导入已下载的源码 ZIP。( 已保留成功读取的文件。)?$/.exec(text);
    if(m)return 'GitHub rate limit reached. Try again after '+m[1]+' local time ('+m[2]+' s), or import a downloaded ZIP on the GitHub tab.'+
      (m[3]?' Files already loaded are still available.':'');
    m=/^(\d+) 个文件为空、不可用或不适合自动读取。$/.exec(text);
    if(m)return m[1]+(m[1]==='1'?' file was':' files were')+' empty, unavailable or unsuitable for automatic import.';
    m=/^(\d+) 个文件超出本次自动读取上限，可单独打开。$/.exec(text);
    if(m)return m[1]+(m[1]==='1'?' file':' files')+' exceeded the automatic import limit. Open '+(m[1]==='1'?'it':'them')+' separately.';
    return text;
  }
  return {local};
})();
