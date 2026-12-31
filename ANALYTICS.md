# Folio 匿名统计与 PostHog 看板

Folio 在本机记录同意状态和日期。未配置统计或用户未同意时，应用不发送统计事件。每个事件都使用全新的随机 ID，无法把官网、下载和应用内活动串联到某个人。请使用事件总数。问卷答复和评分留在问卷平台，不进入 PostHog。

## 配置统计服务

请为 Folio 单独建立一个仅自己可见的 PostHog 项目。只使用免费额度，检查项目的费用上限。客户端只使用 **Project token**，以 `phc_` 开头，能随发布包被看到。它不能用于查看分析结果。服务商能看到连接 IP。事件关闭了地理位置推断和个人档案处理，未启用回放。

- 本地网页版可以在启动前设置 `FOLIO_POSTHOG_PROJECT_TOKEN` 和 `FOLIO_POSTHOG_REGION`（`us` 或 `eu`），再执行 `node start.mjs --browser`。打包的网页版可在 `lib/analytics-config.json` 设置 `projectToken` 和 `region`，重启生效。
- Mac 发布工作流读取同名的 GitHub Actions Variables，发布时写入安装包。确认使用的是公开的项目令牌。正式发布前在测试版检查开关和事件。
- 官网运行 `node build/site.mjs` 生成 `dist/site`。构建时读取上述环境变量或配置文件。更换项目后需要重新构建和部署。官网与应用各自询问同意。
- 验证时先确认默认关闭，再手动开启，打开示例并核对事件。关闭后继续点击不应再有新请求。请使用专门的测试项目，避免污染正式数据。

## 预览和创建看板

在源码目录运行以下命令可以查看看板和全部 SQL。省略参数效果相同。两种方式均不联网。

```sh
node tools/posthog-dashboard.mjs --dry-run
```

要在 PostHog 中建立看板，请先确认目标项目和区域。看板按项目权限可见，脚本不会开启公开分享。如果只想自己查看，请使用只有自己可访问的项目。

1. 在 [PostHog](https://posthog.com/docs/api) 选择目标项目。记下数字项目 ID 和区域，使用与统计上报相同的项目。
2. 创建仅限该项目的临时[个人 API 密钥](https://posthog.com/docs/api/personal-api-keys)，只授予看板和图表的读写权限，涉及 `dashboard:read`、`dashboard:write`、`insight:read` 和 `insight:write`。个人密钥以 `phx_` 开头。它只用于这个管理脚本，不能填进应用、CI、配置文件或发布包。
3. 在 macOS 的 zsh 或 bash 里运行以下代码。先把区域和项目 ID 替换成真实值。到隐藏输入提示时再粘贴密钥。子进程退出后临时变量随之清除。

```sh
(
  export FOLIO_POSTHOG_REGION=us
  export FOLIO_POSTHOG_PROJECT_ID=12345
  printf 'PostHog personal API key (hidden): '
  read -rs POSTHOG_PERSONAL_API_KEY || exit 1
  printf '\n'
  export POSTHOG_PERSONAL_API_KEY
  node tools/posthog-dashboard.mjs --apply
)
```

4. 打开输出的项目内看板链接。核对图表后撤销临时密钥。区域只能填 `us` 或 `eu`。脚本调用官方[看板](https://posthog.com/docs/api/dashboards)和[图表](https://posthog.com/docs/api/insights)接口，不跟随重定向。

脚本只补建缺失项，依靠 `folio-usage-v1` 系列标签识别已建内容。同一项目请一次只运行一个创建进程。若中断，可以重试。发现同名冲突、已开启公开分享、已改变查询或关联时，脚本会停止，不会删除或覆盖已有内容。

## 读懂数字

近 7 天包括今天和之前 6 个 UTC 日。今天尚未结束。图表有固定的时间窗口。

| 指标 | 含义 |
| --- | --- |
| opt_in、first_success | 一份本地状态首次同意统计、首次成功生成。撤回后再次同意或重置数据会重新计算。 |
| active_day、active_week | 一份本地状态每日、每个周一开始的自然周首次活跃各记一次。7 天汇总可跨两个自然周，不能据此推算滚动周去重人数。 |
| generation、success_pct | 每次生成结束记一次。成功率分母包含成功、失败、取消。各 Skill 按固定类别汇总，自定义指令统一归为 custom。 |
| active_minutes、sessions | 期间收到的活跃分钟和会话开始次数。两者之比是估计值，跨窗口的会话会影响结果。 |
| day7_pct | 分母为当天的 opt_in，分子为同一批次恰好第 7 日回访的 day_7。只看第 7 日已结束的最近 7 个队列。没有回访时为零，没有同意记录的日期不显示。 |
| 项目地图、应用内示例、官网 | 分三张图单独查看。官网统计浏览及三种点击次数。下载点击不能证明安装成功。 |

应用只需要对应区域的公开项目令牌 `phc_`。可用 `FOLIO_POSTHOG_REGION` 和 `FOLIO_POSTHOG_PROJECT_TOKEN` 配置本地测试。创建看板不会替应用或官网启用上报。网络阻断、主动拒绝统计和事件丢失都会影响计数，结果只代表收到的样本。
