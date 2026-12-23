/**
 * SlideSaver 官网统一配置文件
 * ---------------------------------------------------------
 * 后续更新版本号、下载链接、视频教程、联系方式或上架 Edge 商店时，
 * 只需要修改这一个文件即可自动生效，无需改动 HTML / JS 逻辑。
 */
window.SLIDESAVER_SITE_CONFIG = {
  // 基本信息
  productName: 'SlideSaver',
  tagline: '你的智慧教学期末复习全能助手',
  version: 'v1.4.1',
  updatedAt: '2026-12-23',
  supportedPlatforms: '集美大学智慧教学平台（kt.jmu.edu.cn） · 课堂派（*.ketangpai.com / *.ketangpai.cn）',

  // 下载与商店链接
  downloads: {
    // 离线 ZIP 下载地址：
    // 1) 部署前运行 scripts/pack-extension.ps1 生成 ZIP 后，可放到 GitHub Releases 或 site/downloads/ 目录
    // 2) 推荐填 GitHub Releases 直链，例如：'https://github.com/你的用户名/SlideSaver/releases/latest/download/SlideSaver-v1.4.1.zip'
    zipUrl: './downloads/SlideSaver-v1.4.1.zip',
    zipFileName: 'SlideSaver-v1.4.1.zip',
    zipSizeHint: '约 294 KB · 含完整离线扩展包',

    // Microsoft Edge 扩展商店链接（已上架；留空则自动隐藏）
    edgeStoreUrl: 'https://microsoftedge.microsoft.com/addons/detail/slidesaver-%C2%B7-%E6%99%BA%E6%85%A7%E6%95%99%E5%AD%A6-ppt-%E4%B8%8E%E6%B5%8B%E8%AF%95/ekcphcenjnjhohpmcfoedaoflkbbampd?hl=zh-CN',

    // Chrome 网上应用店链接（已上架；留空则自动隐藏）
    chromeStoreUrl: 'https://chromewebstore.google.com/detail/slidesaver-%C2%B7-%E6%99%BA%E6%85%A7%E6%95%99%E5%AD%A6-ppt-%E4%B8%8E%E6%B5%8B%E8%AF%95/djhelammfaaejbjocgphmhmlbofbcbeg?hl=zh-CN',

    // 开源仓库地址（留空则隐藏 GitHub 链接）
    githubRepoUrl: 'https://github.com/huangjiachi777/SlideSaver'
  },

  // 视频教程配置（三选一填写即可；若都留空，页面会显示引导文案）
  videoTutorial: {
    title: '45 秒看懂 ZIP 解压与浏览器加载安装',
    duration: '45 秒 · 1080P 带中文配音',
    // 方式 1（可选）：填 B 站 BV 号，例如 'BV1xx411c7mD'，页面会自动嵌入 B 站播放器
    bilibiliBvid: '',
    // 方式 2：自定义 iframe 嵌入地址
    embedUrl: '',
    // 方式 3：站内直链 MP4 文件（已内置 1080P 动效教程视频）
    mp4Url: './assets/install-tutorial.mp4',
    posterUrl: './assets/install-tutorial-poster.jpg',
    // 视频外部观看链接（可选，供点击“去 B 站全屏看”）
    watchUrl: ''
  },

  // 反馈渠道配置（留空项会自动切换为内置“一键复制反馈模板”兜底，不留死链）
  feedback: {
    // 问卷星在线反馈与新学校适配表单
    bugFormUrl: 'https://v.wjx.cn/vm/Y5nLXVQ.aspx',
    // 新学校适配申请表单链接（如与上方共用同一问卷，保持留空即可，避免出现两个重复按钮）
    schoolAdaptUrl: '',
    // GitHub Issues 链接（可选）
    githubIssuesUrl: 'https://github.com/huangjiachi777/SlideSaver/issues'
  },

  // 个人联系与社群渠道（按需填写，留空的卡片会自动隐藏）
  contact: {
    email: 'tiki0208@163.com',
    qqGroup: '674937130',
    qqGroupUrl: '',     // 可选：QQ 群一键加群链接
    wechatId: '',       // 如不公开个人微信号，保持留空即可自动隐藏
    bilibiliUrl: '',    // 例如 'https://space.bilibili.com/你的UID'
    xiaohongshuUrl: '', // 例如 'https://www.xiaohongshu.com/user/profile/...'
    coffeeQrUrl: './assets/coffee-qr.jpg',
    coffeeTitle: '请 Ti.Ki 喝杯冰美式 ☕',
    coffeeDesc: 'SlideSaver 永久免费开源。如果有帮助你顺利度过期末周，欢迎微信扫码随缘投喂~',
    afdianUrl: ''       // 可选：爱发电赞赏主页
  }
};
