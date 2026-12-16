const $ = new Env('BoxJs')

// 为 eval 准备的上下文环境
const $eval_env = {}

$.version = '0.20.0'
$.versionType = 'beta'

// 发出的请求需要需要 Surge、QuanX 的 rewrite
$.isNeedRewrite = true

/**
 * ===================================
 * 持久化属性: BoxJs 自有的数据结构
 * ===================================
 */

// 存储`用户偏好`
$.KEY_usercfgs = 'chavy_boxjs_userCfgs'
// 存储`应用会话`
$.KEY_sessions = 'chavy_boxjs_sessions'
// 存储`页面缓存`
$.KEY_web_cache = 'chavy_boxjs_web_cache'
// 存储`应用订阅缓存`
$.KEY_app_subCaches = 'chavy_boxjs_app_subCaches'
// 存储`全局备份` (弃用, 改用 `chavy_boxjs_backups`)
$.KEY_globalBaks = 'chavy_boxjs_globalBaks'
// 存储`备份索引`
$.KEY_backups = 'chavy_boxjs_backups'
// 存储`当前会话` (配合切换会话, 记录当前切换到哪个会话)
$.KEY_cursessions = 'chavy_boxjs_cur_sessions'

/**
 * ===================================
 * 持久化属性: BoxJs 公开的数据结构
 * ===================================
 */

// 存储用户访问`BoxJs`时使用的域名
$.KEY_boxjs_host = 'boxjs_host'

// 请求响应体 (返回至页面的结果)
$.json = $.name // `接口`类请求的响应体
$.html = $.name // `页面`类请求的响应体

// 页面源码地址
$.web = `https://cdn.jsdelivr.net/gh/chavyleung/scripts@${
  $.version
}/box/chavy.boxjs.html?_=${new Date().getTime()}`
// 版本说明地址 (Release Note)
$.ver = `https://raw.githubusercontent.com/chavyleung/scripts/master/box/release/box.release.json`

!(async () => {
  // 勿扰模式
  $.isMute = [true, 'true'].includes($.getdata('@chavy_boxjs_userCfgs.isMute'))

  // 请求路径
  $.path = getPath($request.url)

  // 请求参数 /api/save?id=xx&name=xx => {id: 'xx', name: 'xx'}
  const [, query] = $.path.split('?')
  $.queries = query
    ? query.split('&').reduce((obj, cur) => {
        const [key, val] = cur.split('=')
        obj[key] = val
        return obj
      }, {})
    : {}

  const reqMethod = ($request.method || '').toUpperCase()
  // 请求类型: GET
  $.isGet = reqMethod === 'GET'
  // 请求类型: POST
  $.isPost = reqMethod === 'POST'
  // 请求类型: OPTIONS
  $.isOptions = reqMethod === 'OPTIONS'

  // 请求类型: page、api、query、mcp
  $.type = 'page'
  // MCP 请求: /mcp
  $.isMcp = /^\/mcp(\/|$|\?)/.test($.path) && !$.isOptions
  // 查询请求: /query/xxx
  $.isQuery = !$.isMcp && $.isGet && /^\/query\/.*?/.test($.path)
  // 接口请求: /api/xxx
  $.isApi = !$.isMcp && $.isPost && /^\/api\/.*?/.test($.path)
  // 页面请求: /xxx
  $.isPage = !$.isMcp && $.isGet && !$.isQuery && !$.isApi

  // 升级用户数据
  upgradeUserData()
  // 升级备份数据
  upgradeGlobalBaks()

  // 处理预检请求
  if ($.isOptions) {
    $.type = 'options'
    await handleOptions()
  }
  // 处理`MCP`请求
  else if ($.isMcp) {
    $.type = 'mcp'
    await handleMcp()
  }
  // 处理`页面`请求
  else if ($.isPage) {
    $.type = 'page'
    await handlePage()
  }
  // 处理`查询`请求
  else if ($.isQuery) {
    $.type = 'query'
    await handleQuery()
  }
  // 处理`接口`请求
  else if ($.isApi) {
    $.type = 'api'
    await handleApi()
  }
})()
  .catch((e) => $.logErr(e))
  .finally(() => doneBox())

/**
 * http://boxjs.com/ => `http://boxjs.com`
 * http://boxjs.com/app/jd => `http://boxjs.com`
 */
function getHost(url) {
  return url.slice(0, url.indexOf('/', 8))
}

/**
 * http://boxjs.com/ => ``
 * http://boxjs.com/api/getdata => `/api/getdata`
 */
function getPath(url) {
  // 如果以`/`结尾, 去掉最后一个`/`
  const end = url.lastIndexOf('/') === url.length - 1 ? -1 : undefined
  // slice第二个参数传 undefined 会直接截到最后
  // indexOf第二个参数用来跳过前面的 "https://"
  return url.slice(url.indexOf('/', 8), end)
}

/**
 * ===================================
 * 处理前端请求
 * ===================================
 */

/**
 * 处理`页面`请求
 */
async function handlePage() {
  // 获取 BoxJs 数据
  const boxdata = getBoxData()
  boxdata.syscfgs.isDebugMode = false

  // 调试模式: 是否每次都获取新的页面
  const isDebugWeb = [true, 'true'].includes(
    $.getdata('@chavy_boxjs_userCfgs.isDebugWeb')
  )
  const debugger_web = $.getdata('@chavy_boxjs_userCfgs.debugger_web')
  const cache = $.getjson($.KEY_web_cache, null)

  // 如果没有开启调试模式，且当前版本与缓存版本一致，且直接取缓存
  if (!isDebugWeb && cache && cache.version === $.version) {
    $.html = cache.cache
  }
  // 如果开启了调试模式，并指定了 `debugger_web` 则从指定的地址获取页面
  else {
    if (isDebugWeb && debugger_web) {
      // 调试地址后面拼时间缀, 避免 GET 缓存
      const isQueryUrl = debugger_web.includes('?')
      $.web = `${debugger_web}${
        isQueryUrl ? '&' : '?'
      }_=${new Date().getTime()}`
      boxdata.syscfgs.isDebugMode = true
      console.log(`[WARN] 调试模式: $.web = : ${$.web}`)
    }
    // 如果调用这个方法来获取缓存, 且标记为`非调试模式`
    const getcache = () => {
      console.log(`[ERROR] 调试模式: 正在使用缓存的页面!`)
      boxdata.syscfgs.isDebugMode = false
      return $.getjson($.KEY_web_cache).cache
    }
    await $.http.get($.web).then(
      (resp) => {
        if (/<title>BoxJs<\/title>/.test(resp.body)) {
          // 返回页面源码, 并马上存储到持久化仓库
          $.html = resp.body
          const cache = { version: $.version, cache: $.html }
          $.setjson(cache, $.KEY_web_cache)
        } else {
          // 如果返回的页面源码不是预期的, 则从持久化仓库中获取
          $.html = getcache()
        }
      },
      // 如果获取页面源码失败, 则从持久化仓库中获取
      () => ($.html = getcache())
    )
  }
  // 根据偏好设置, 替换首屏颜色 (如果是`auto`则交由页面自适应)
  const theme = $.getdata('@chavy_boxjs_userCfgs.theme')
  if (theme === 'light') {
    $.html = $.html.replace('#121212', '#fff')
  } else if (theme === 'dark') {
    $.html = $.html.replace('#fff', '#121212')
  }
  /**
   * 后端渲染数据, 感谢 https://t.me/eslint 提供帮助
   *
   * 如果直接渲染到 box: null 会出现双向绑定问题
   * 所以先渲染到 `boxServerData: null` 再由前端 `this.box = this.boxServerData` 实现双向绑定
   */
  $.html = $.html.replace(
    'boxServerData: null',
    'boxServerData:' + JSON.stringify(boxdata)
  )

  // 调试模式支持 vue Devtools (只有在同时开启调试模式和指定了调试地址才生效)
  // vue.min.js 生效时, 会导致 @click="window.open()" 报 "window" is not defined 错误
  if (isDebugWeb && debugger_web) {
    $.html = $.html.replace('vue.min.js', 'vue.js')
  }
}

/**
 * 处理`查询`请求
 */
async function handleQuery() {
  const referer = $request.headers.referer || $request.headers.Referer
  if (!/^https?:\/\/(.+\.)?boxjs\.(com|net)\//.test(referer)) {
    const isMuteQueryAlert = [true, 'true'].includes(
      $.getdata('@chavy_boxjs_userCfgs.isMuteQueryAlert')
    )

    if (!isMuteQueryAlert) {
      // 关闭静默状态
      const _isMute = $.isMute
      $.isMute = false

      $.msg(
        $.name,
        '❗️发现有脚本或人正在读取你的数据',
        [
          '请注意数据安全, 你可以: ',
          '1. 在 BoxJs 的脚本日志中查看详情',
          '2. 在 BoxJs 的页面 (侧栏) 中 "不显示查询警告"'
        ].join('\n')
      )

      // 还原静默状态
      $.isMute = _isMute
    }

    $.log(
      [
        '',
        '❗️❗️❗️ 发现有脚本或人正在读取你的数据 ❗️❗️❗️',
        JSON.stringify($request),
        ''
      ].join('\n')
    )
  }

  const [, query] = $.path.split('/query')
  if (/^\/boxdata/.test(query)) {
    $.json = getBoxData()
  } else if (/^\/baks/.test(query)) {
    const [, backupId] = query.split('/baks/')
    $.json = $.getjson(backupId)
  } else if (/^\/versions$/.test(query)) {
    await getVersions(true)
  } else if (/^\/data/.test(query)) {
    const [, dataKey] = query.split('/data/')
    $.json = {
      key: dataKey,
      val: $.getdata(dataKey)
    }
  }
}

/**
 * 处理 API 请求
 */
async function handleApi() {
  const [, api] = $.path.split('/api')

  const apiHandlers = {
    '/save': apiSave,
    '/addAppSub': apiAddAppSub,
    '/addAppSubRaw': apiAddAppSubRaw,
    '/deleteAppSub': apiDeleteAppSub,
    '/reloadAppSub': apiReloadAppSub,
    '/delGlobalBak': apiDelGlobalBak,
    '/updateGlobalBak': apiUpdateGlobalBak,
    '/saveGlobalBak': apiSaveGlobalBak,
    '/impGlobalBak': apiImpGlobalBak,
    '/revertGlobalBak': apiRevertGlobalBak,
    '/runScript': apiRunScript,
    '/saveData': apiSaveData,
    '/surge': apiSurge,
    '/update': apiUpdate
  }

  for (const [key, handler] of Object.entries(apiHandlers)) {
    if (api === key || api.startsWith(`${key}?`)) {
      await handler()
      break
    }
  }
}

async function handleOptions() {}

/**
 * ===================================
 * 获取基础数据
 * ===================================
 */

function getBoxData() {
  const datas = {}

  const extraDatas =
    $.getdata(`${$.KEY_usercfgs.replace('#', '@')}.gist_cache_key`) || []

  extraDatas.forEach((key) => {
    datas[key] = $.getdata(key)
  })

  const usercfgs = getUserCfgs()
  const sessions = getAppSessions()
  const curSessions = getCurSessions()
  const sysapps = getSystemApps()
  const syscfgs = getSystemCfgs()
  const appSubCaches = getAppSubCaches()
  const globalbaks = getGlobalBaks()

  // 把 `内置应用`和`订阅应用` 里需要持久化属性放到`datas`
  sysapps.forEach((app) => {
    const newDatas = getAppDatas(app)
    Object.assign(datas, newDatas)
  })
  usercfgs.appsubs.forEach((sub) => {
    const subcache = appSubCaches[sub.url]
    if (subcache && subcache.apps && Array.isArray(subcache.apps)) {
      subcache.apps.forEach((app) => {
        const newDatas = getAppDatas(app)
        Object.assign(datas, newDatas)
      })
    }
  })

  const box = {
    datas,
    usercfgs,
    sessions,
    curSessions,
    sysapps,
    syscfgs,
    appSubCaches,
    globalbaks
  }

  return box
}

/**
 * 获取系统配置
 */
function getSystemCfgs() {
  // prettier-ignore
  return {
    env: $.isStash() ? 'Stash' : $.isShadowrocket() ? 'Shadowrocket' : $.isLoon() ? 'Loon' : $.isQuanX() ? 'QuanX' : $.isEgern() ? 'Egern' : $.isSurge() ? 'Surge' : 'Node',
    version: $.version,
    versionType: $.versionType,
    envs: [
      { id: 'Surge', icons: ['https://raw.githubusercontent.com/Orz-3/mini/none/surge.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/surge.png'] },
      { id: 'QuanX', icons: ['https://raw.githubusercontent.com/Orz-3/mini/none/quanX.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/quantumultx.png'] },
      { id: 'Loon', icons: ['https://raw.githubusercontent.com/Orz-3/mini/none/loon.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/loon.png'] },
      { id: 'Shadowrocket', icons: ['https://raw.githubusercontent.com/Orz-3/mini/master/Alpha/shadowrocket.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/shadowrocket.png'] },
      { id: 'Stash', icons: ['https://raw.githubusercontent.com/Orz-3/mini/master/Alpha/stash.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/stash.png'] },
      { id: 'Egern', icons: ['https://raw.githubusercontent.com/Orz-3/mini/master/Alpha/appstore.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/appstore.png'] }
    ],
    chavy: { id: 'ChavyLeung', icon: 'https://avatars3.githubusercontent.com/u/29748519', repo: 'https://github.com/chavyleung/scripts' },
    senku: { id: 'GideonSenku', icon: 'https://avatars1.githubusercontent.com/u/39037656', repo: 'https://github.com/GideonSenku' },
    id77: { id: 'id77', icon: 'https://avatars0.githubusercontent.com/u/9592236', repo: 'https://github.com/id77' },
    orz3: { id: 'Orz-3', icon: 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/Orz-3.png', repo: 'https://github.com/Orz-3/' },
    boxjs: { id: 'BoxJs', show: false, icon: 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/box.png', icons: ['https://raw.githubusercontent.com/Orz-3/mini/master/Alpha/box.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/box.png'], repo: 'https://github.com/chavyleung/scripts' },
    defaultIcons: ['https://raw.githubusercontent.com/Orz-3/mini/master/Alpha/appstore.png', 'https://raw.githubusercontent.com/Orz-3/mini/master/Color/appstore.png']
  }
}

/**
 * 获取内置应用
 */
function getSystemApps() {
  // prettier-ignore
  const sysapps = [
    {
      id: 'BoxSetting',
      name: '偏好设置',
      descs: ['可手动执行一些抹掉数据的脚本', '可设置明暗两种主题下的主色调', '可设置壁纸清单'],
      keys: [
        '@chavy_boxjs_userCfgs.httpapi',
        '@chavy_boxjs_userCfgs.bgimg',
        '@chavy_boxjs_userCfgs.http_backend',
        '@chavy_boxjs_userCfgs.color_dark_primary',
        '@chavy_boxjs_userCfgs.color_light_primary'
      ],
      settings: [
        { id: '@chavy_boxjs_userCfgs.httpapis', name: 'HTTP-API (Surge)', val: '', type: 'textarea', placeholder: ',examplekey@127.0.0.1:6166', autoGrow: true, rows: 2, persistentHint:true, desc: '示例: ,examplekey@127.0.0.1:6166! 注意: 以逗号开头, 逗号分隔多个地址, 可加回车' },
        { id: '@chavy_boxjs_userCfgs.httpapi_timeout', name: 'HTTP-API Timeout (Surge)', val: 20, type: 'number', persistentHint:true, desc: '如果脚本作者指定了超时时间, 会优先使用脚本指定的超时时间.' },
        { id: '@chavy_boxjs_userCfgs.http_backend', name: 'HTTP Backend (Quantumult X)', val: '', type: 'text',placeholder: 'http://127.0.0.1:9999', persistentHint:true, desc: '示例: http://127.0.0.1:9999 ! 注意: 必须是以 http 开头的完整路径, 不能是 / 结尾' },
        { id: '@chavy_boxjs_userCfgs.debugger_webs', name: '调试地址', val: 'Dev体验,https://raw.githubusercontent.com/chavyleung/scripts/boxjs.dev/box/chavy.boxjs.html', type: 'textarea', placeholder: '每行一个配置，用逗号分割每个配置的名字和链接：配置,url', persistentHint:true, autoGrow: true, rows: 2, desc: '逗号分隔名字和链接, 回车分隔多个地址' },
        { id: '@chavy_boxjs_userCfgs.bgimgs', name: '背景图片清单', val: '无,\n跟随系统,跟随系统\nlight,http://api.btstu.cn/sjbz/zsy.php\ndark,https://uploadbeta.com/api/pictures/random\n妹子,http://api.btstu.cn/sjbz/zsy.php', type: 'textarea', placeholder: '无,{回车} 跟随系统,跟随系统{回车} light,图片地址{回车} dark,图片地址{回车} 妹子,图片地址', persistentHint:true, autoGrow: true, rows: 2, desc: '逗号分隔名字和链接, 回车分隔多个地址' },
        { id: '@chavy_boxjs_userCfgs.bgimg', name: '背景图片', val: '', type: 'text', placeholder: 'http://api.btstu.cn/sjbz/zsy.php', persistentHint:true, desc: '输入背景图标的在线链接' },
        { id: '@chavy_boxjs_userCfgs.changeBgImgEnterDefault', name: '手势进入壁纸模式默认背景图片', val: '', type: 'text', placeholder: '填写上面背景图片清单的值', persistentHint:true, desc: '' },
        { id: '@chavy_boxjs_userCfgs.changeBgImgOutDefault', name: '手势退出壁纸模式默认背景图片', val: '', type: 'text', placeholder: '填写上面背景图片清单的值', persistentHint:true, desc: '' },
        { id: '@chavy_boxjs_userCfgs.color_light_primary', name: '明亮色调', canvas: true, val: '#F7BB0E', type: 'colorpicker', desc: '' },
        { id: '@chavy_boxjs_userCfgs.color_dark_primary', name: '暗黑色调', canvas: true, val: '#2196F3', type: 'colorpicker', desc: '' }
      ],
      scripts: [
        {
          name: "抹掉：所有缓存",
          script: "https://raw.githubusercontent.com/chavyleung/scripts/master/box/scripts/boxjs.revert.caches.js"
        },
        {
          name: "抹掉：收藏应用",
          script: "https://raw.githubusercontent.com/chavyleung/scripts/master/box/scripts/boxjs.revert.usercfgs.favapps.js"
        },
        {
          name: "抹掉：用户偏好",
          script: "https://raw.githubusercontent.com/chavyleung/scripts/master/box/scripts/boxjs.revert.usercfgs.js"
        },
        {
          name: "抹掉：所有会话",
          script: "https://raw.githubusercontent.com/chavyleung/scripts/master/box/scripts/boxjs.revert.usercfgs.sessions.js"
        },
        {
          name: "抹掉：所有备份",
          script: "https://raw.githubusercontent.com/chavyleung/scripts/master/box/scripts/boxjs.revert.baks.js"
        },
        {
          name: "抹掉：BoxJs (注意备份)",
          script: "https://raw.githubusercontent.com/chavyleung/scripts/master/box/scripts/boxjs.revert.boxjs.js"
        }
      ],
      author: '@chavyleung',
      repo: 'https://github.com/chavyleung/scripts/blob/master/box/switcher/box.switcher.js',
      icons: [
        'https://raw.githubusercontent.com/chavyleung/scripts/master/box/icons/BoxSetting.mini.png',
        'https://raw.githubusercontent.com/chavyleung/scripts/master/box/icons/BoxSetting.png'
      ]
    },
    {
      id: 'BoxSwitcher',
      name: '会话切换',
      desc: '打开静默运行后, 切换会话将不再发出系统通知 \n注: 不影响日志记录',
      keys: [],
      settings: [{ id: 'CFG_BoxSwitcher_isSilent', name: '静默运行', val: false, type: 'boolean', desc: '切换会话时不发出系统通知!' }],
      author: '@chavyleung',
      repo: 'https://github.com/chavyleung/scripts/blob/master/box/switcher/box.switcher.js',
      icons: [
        'https://raw.githubusercontent.com/chavyleung/scripts/master/box/icons/BoxSwitcher.mini.png',
        'https://raw.githubusercontent.com/chavyleung/scripts/master/box/icons/BoxSwitcher.png'
      ],
      script: 'https://raw.githubusercontent.com/chavyleung/scripts/master/box/switcher/box.switcher.js'
    },
    {
      id: "BoxGist",
      name: "Gist备份",
      keys: [
        "@gist.token",
        "@gist.username",
        "@gist.split",
        "@gist.revision_options",
        "@gist.backup_type"
      ],
      author: "@dompling",
      repo: "https://github.com/dompling/Script/tree/master/gist",
      icons: [
        "https://raw.githubusercontent.com/Former-Years/icon/master/github-bf.png",
        "https://raw.githubusercontent.com/Former-Years/icon/master/github-bf.png"
      ],
      descs_html: [
        "<h2>Token的获取方式</h2>",
        "<ol>头像菜单 -></ol>",
        "<ol>Settings -></ol>",
        "<ol>Developer settings -></ol>",
        "<ol>Personal access tokens -></ol>",
        "<ol>Generate new token -></ol>",
        "<ol>在里面找到 gist 勾选提交</ol>",
        "<h2>Gist Revision Id</h2>",
        "<ol>打开Gist项目</ol>",
        "<ol>默认为Code，选择Revisions</ol>",
        "<ol>找到需要恢复的版本文件</ol>",
        "<ol>点击右上角【...】>【View file】</ol>",
        "<ol>浏览器地址最后一串为 RevisionId</ol>"
      ],
      scripts: [
        {
          name: "备份 Gist",
          script: "https://raw.githubusercontent.com/dompling/Script/master/gist/backup.js"
        },
        {
          name: "从 Gist 恢复",
          script: "https://raw.githubusercontent.com/dompling/Script/master/gist/restore.js"
        },
        {
          name: "更新历史版本",
          script: "https://raw.githubusercontent.com/dompling/Script/master/gist/commit.js"
        }
      ],
      settings: [
        {
          id: "@gist.split",
          name: "用户数据分段",
          val: null,
          type: "number",
          placeholder: "用户数据过大时，请进行拆分防止内存警告⚠️",
          desc: "值为数字，拆分段数比如 2 就拆分成两个 datas."
        },
        {
          id: "@gist.revision_id",
          type: "modalSelects",
          name: "历史版本RevisionId",
          desc: "不填写时，默认获取最新，恢复后会自动清空。选择无内容时，请运行上方更新历史版本",
          items: "@gist.revision_options"
        },
        {
          id: "@gist.backup_type",
          name: "备份/恢复内容",
          val: "usercfgs,datas,sessions,curSessions,backups,appSubCaches",
          type: "checkboxes",
          items: [
            {
              key: "usercfgs",
              label: "用户偏好"
            },
            {
              key: "datas",
              label: "用户数据"
            },
            {
              key: "sessions",
              label: "应用会话"
            },
            {
              key: "curSessions",
              label: "当前会话"
            },
            {
              key: "backups",
              label: "备份索引"
            },
            {
              key: "appSubCaches",
              label: "应用订阅缓存"
            }
          ]
        },
        {
          id: "@gist.username",
          name: "用户名",
          val: null,
          type: "text",
          placeholder: "github 用户名",
          desc: "必填"
        },
        {
          id: "@gist.token",
          name: "Personal access tokens",
          val: null,
          type: "text",
          placeholder: "github personal access tokens",
          desc: "必填"
        }
      ]
    }
  ]
  return sysapps
}

/**
 * 获取用户配置
 */
function getUserCfgs() {
  const defcfgs = {
    gist_cache_key: [],

    favapps: [],
    appsubs: [],
    viewkeys: [],
    isPinedSearchBar: true,
    httpapi: 'examplekey@127.0.0.1:6166',
    http_backend: ''
  }
  const usercfgs = Object.assign(defcfgs, $.getjson($.KEY_usercfgs, {}))

  // 处理异常数据：删除所有为 null 的订阅
  if (usercfgs.appsubs.includes(null)) {
    usercfgs.appsubs = usercfgs.appsubs.filter((sub) => sub)
    $.setjson(usercfgs, $.KEY_usercfgs)
  }

  return usercfgs
}

/**
 * 获取`应用订阅`缓存
 */
function getAppSubCaches() {
  return $.getjson($.KEY_app_subCaches, {})
}

/**
 * 获取全局备份列表
 */
function getGlobalBaks() {
  let backups = $.getjson($.KEY_backups, [])

  // 处理异常数据：删除所有为 null 的备份
  if (backups.includes(null)) {
    backups = backups.filter((bak) => bak)
    $.setjson(backups, $.KEY_backups)
  }

  return backups
}

/**
 * 获取版本清单
 */
function getVersions() {
  return $.http.get($.ver).then(
    (resp) => {
      try {
        $.json = $.toObj(resp.body)
      } catch {
        $.json = {}
      }
    },
    () => ($.json = {})
  )
}

/**
 * 获取应用会话
 */
function getAppSessions() {
  return $.getjson($.KEY_sessions, []) || []
}

/**
 * 获取当前切换到哪个会话
 */
function getCurSessions() {
  return $.getjson($.KEY_cursessions, {}) || {}
}

/**
 * ===================================
 * 接口类函数
 * ===================================
 */

function getAppDatas(app) {
  const datas = {}
  const nulls = [null, undefined, 'null', 'undefined']
  if (app.keys && Array.isArray(app.keys)) {
    app.keys.forEach((key) => {
      const val = $.getdata(key)
      datas[key] = nulls.includes(val) ? null : val
    })
  }
  if (app.settings && Array.isArray(app.settings)) {
    app.settings.forEach((setting) => {
      const key = setting.id
      const dataval = $.getdata(key)
      datas[key] = nulls.includes(dataval) ? null : dataval

      if (setting.type === 'boolean') {
        setting.val = nulls.includes(dataval)
          ? setting.val
          : dataval === 'true' || dataval === true
      } else if (setting.type === 'int') {
        setting.val = dataval * 1 || setting.val
      } else if (setting.type === 'checkboxes') {
        if (!nulls.includes(dataval) && typeof dataval === 'string') {
          setting.val = dataval ? dataval.split(',') : []
        } else {
          setting.val = Array.isArray(setting.val)
            ? setting.val
            : setting.val.split(',')
        }
      } else {
        setting.val = dataval || setting.val
      }

      if (setting.type === 'modalSelects') {
        setting.items = datas?.[setting.items] || []
      }
    })
  }
  return datas
}

function dealKey(str) {
  const [rootKey, delIndex] = str.split('.')
  if (rootKey && rootKey.indexOf('@') > -1 && delIndex !== undefined) {
    const key = rootKey.replace('@', '')
    const datas = JSON.parse($.getdata(key))
    if (Array.isArray(datas) && delIndex <= datas.length - 1) {
      datas.splice(delIndex, 1)
      $.setdata(JSON.stringify(datas), key)
    }
  }
}

async function apiSave() {
  const data = $.toObj($request.body)
  if (Array.isArray(data)) {
    data.forEach((dat) => {
      if (dat.val === null) {
        dealKey(dat.key)
      } else {
        $.setdata(dat.val, dat.key)
      }
    })
  } else {
    if (data.val === null) {
      dealKey(data.key)
    } else {
      $.setdata(data.val, data.key)
    }
  }

  const appId = $.queries['appid']
  if (appId) {
    updateCurSesssions(appId, data)
  }

  $.json = getBoxData()
}

async function apiUpdate() {
  const data = $.toObj($request.body)
  const path = data.path.split('.')
  const val = data.val
  const key = path.shift()
  // 必须用 hasOwnProperty：val 为 false 时 data.val && … 会误判为跳过更新
  if (path.join('.') && Object.prototype.hasOwnProperty.call(data, 'val')) {
    switch (key) {
      case 'usercfgs':
        const usercfgs = getUserCfgs()
        update(usercfgs, path.join('.'), val)
        $.setjson(usercfgs, $.KEY_usercfgs)
        break
      default:
        break
    }
  }
  $.json = getBoxData()
}

async function apiAddAppSub() {
  const sub = $.toObj($request.body)
  // 添加订阅
  const usercfgs = getUserCfgs()
  usercfgs.appsubs.push(sub)
  $.setjson(usercfgs, $.KEY_usercfgs)
  // 加载订阅缓存
  await reloadAppSubCache(sub.url)
  $.json = getBoxData()
}

function addAppSubRawCore(req) {
  req = req || {}
  const rawText =
    typeof req.json === 'string'
      ? req.json
      : req.subscription && typeof req.subscription === 'object'
        ? JSON.stringify(req.subscription)
        : ''

  // 体积上限，避免撑爆存储 / 拖垮客户端
  const MAX_RAW_BYTES = 512 * 1024
  if (rawText.length === 0) {
    return { ok: false, code: -1, message: '订阅内容为空' }
  }
  if (rawText.length > MAX_RAW_BYTES) {
    return { ok: false, code: -1, message: '订阅内容过大' }
  }

  // 严格解析：必须是合法 JSON 对象，含 id，且 apps 为数组
  const sub = $.toObj(rawText)
  if (!sub || typeof sub !== 'object' || Array.isArray(sub)) {
    return { ok: false, code: -1, message: '订阅内容不是合法 JSON 对象' }
  }
  if (!Object.prototype.hasOwnProperty.call(sub, 'id') || !sub.id) {
    return { ok: false, code: -1, message: '订阅缺少 id 字段' }
  }
  if (!Array.isArray(sub.apps)) {
    return { ok: false, code: -1, message: '订阅 apps 字段格式错误' }
  }

  // 无远程地址：用订阅自带 id 作 key（客户端 appSubCaches / appsubs 均按 url 索引，
  // 故这里让 url 字段等于 id，两处对齐即可，不引入任何伪协议前缀）
  const id = req.id || sub.id

  // 写入订阅缓存（与 reloadAppSubCache 一致的结构）
  const subcaches = getAppSubCaches()
  subcaches[id] = sub
  subcaches[id].url = id
  subcaches[id].updateTime = new Date()
  if (req.name) subcaches[id].name = req.name
  $.setjson(subcaches, $.KEY_app_subCaches)

  // 写入订阅引用列表（按 id 去重，避免重复粘贴产生多条）
  const usercfgs = getUserCfgs()
  usercfgs.appsubs = usercfgs.appsubs.filter((e) => e && e.id !== id)
  usercfgs.appsubs.push({ url: id, enable: true, id })
  $.setjson(usercfgs, $.KEY_usercfgs)

  $.log(`添加订阅(粘贴), 成功! id=${id}`)
  return {
    ok: true,
    id,
    name: subcaches[id].name || id,
    appCount: sub.apps.length
  }
}

async function apiAddAppSubRaw() {
  // 直接粘贴 JSON 内容添加订阅（非远程 URL）
  // body: { json: '<订阅JSON字符串>', id, name }
  const req = $.toObj($request.body) || {}
  const res = addAppSubRawCore(req)
  if (!res.ok) {
    $.json = { code: res.code, message: res.message }
    return
  }
  $.json = getBoxData()
}

async function apiDeleteAppSub() {
  const sub = $.toObj($request.body)
  // 添加订阅
  const usercfgs = getUserCfgs()
  usercfgs.appsubs = usercfgs.appsubs.filter((e) => e.url !== sub.url)
  $.setjson(usercfgs, $.KEY_usercfgs)
  $.json = getBoxData()
}

async function apiReloadAppSub() {
  const sub = $.toObj($request.body)
  if (sub) {
    await reloadAppSubCache(sub.url)
  } else {
    await reloadAppSubCaches()
  }
  $.json = getBoxData()
}

async function apiDelGlobalBak() {
  const backup = $.toObj($request.body)
  const backups = $.getjson($.KEY_backups, [])
  const bakIdx = backups.findIndex((b) => b.id === backup.id)
  if (bakIdx > -1) {
    backups.splice(bakIdx, 1)
    $.setdata('', backup.id)
    $.setjson(backups, $.KEY_backups)
  }
  $.json = getBoxData()
}

async function apiUpdateGlobalBak() {
  const { id: backupId, name: backupName } = $.toObj($request.body)
  const backups = $.getjson($.KEY_backups, [])
  const backup = backups.find((b) => b.id === backupId)
  if (backup) {
    backup.name = backupName
    $.setjson(backups, $.KEY_backups)
  }
  $.json = getBoxData()
}

async function apiRevertGlobalBak() {
  const { id: bakcupId } = $.toObj($request.body)
  const backup = $.getjson(bakcupId)
  if (backup) {
    const {
      chavy_boxjs_sysCfgs,
      chavy_boxjs_sysApps,
      chavy_boxjs_sessions,
      chavy_boxjs_userCfgs,
      chavy_boxjs_cur_sessions,
      chavy_boxjs_app_subCaches,
      ...datas
    } = backup
    $.setdata(JSON.stringify(chavy_boxjs_sessions), $.KEY_sessions)
    $.setdata(JSON.stringify(chavy_boxjs_userCfgs), $.KEY_usercfgs)
    $.setdata(JSON.stringify(chavy_boxjs_cur_sessions), $.KEY_cursessions)
    $.setdata(JSON.stringify(chavy_boxjs_app_subCaches), $.KEY_app_subCaches)
    const isNull = (val) =>
      [undefined, null, 'null', 'undefined', ''].includes(val)
    Object.keys(datas).forEach((datkey) =>
      $.setdata(isNull(datas[datkey]) ? '' : `${datas[datkey]}`, datkey)
    )
  }
  const boxdata = getBoxData()
  $.json = boxdata
}

async function apiSaveGlobalBak() {
  const backups = $.getjson($.KEY_backups, [])
  const boxdata = getBoxData()
  const backup = $.toObj($request.body)
  const backupData = {}
  backupData['chavy_boxjs_userCfgs'] = boxdata.usercfgs
  backupData['chavy_boxjs_sessions'] = boxdata.sessions
  backupData['chavy_boxjs_cur_sessions'] = boxdata.curSessions
  backupData['chavy_boxjs_app_subCaches'] = boxdata.appSubCaches
  Object.assign(backupData, boxdata.datas)
  backups.push(backup)
  $.setjson(backups, $.KEY_backups)
  $.setjson(backupData, backup.id)
  $.json = getBoxData()
}

async function apiImpGlobalBak() {
  const backups = $.getjson($.KEY_backups, [])
  const backup = $.toObj($request.body)
  const backupData = backup.bak
  delete backup.bak
  backups.push(backup)
  $.setjson(backups, $.KEY_backups)
  $.setjson(backupData, backup.id)
  $.json = getBoxData()
}

async function runScriptCore(opts) {
  opts = opts || {}
  const prevMute = $.isMute
  // 取消勿扰模式
  $.isMute = false
  try {
    const httpapi = ($.getdata('@chavy_boxjs_userCfgs.httpapi') || '').trim()
    const ishttpapi =
      /.*?@.*?:[0-9]+/.test(httpapi) &&
      !/^examplekey@127\.0\.0\.1:6166$/.test(httpapi)
    let script_text = null
    if (opts.isRemote || (!opts.script && opts.url)) {
      await $.getScript(opts.url).then((script) => (script_text = script))
    } else {
      script_text = opts.script
    }
    if (!script_text || typeof script_text !== 'string') {
      throw new Error('脚本内容为空，请提供有效的 script 或 url')
    }
    if (opts.argument !== undefined && opts.argument !== null) {
      script_text = `globalThis.$argument=${JSON.stringify(
        typeof opts.argument === 'string'
          ? opts.argument
          : JSON.stringify(opts.argument)
      )};${script_text}`
    }
    const useHttpApi =
      opts.mode === 'eval'
        ? false
        : $.isSurge() &&
          !$.isLoon() &&
          !$.isShadowrocket() &&
          !$.isStash() &&
          ishttpapi
    if (opts.mode === 'httpapi' && !useHttpApi) {
      throw new Error(
        'mode="httpapi" 仅在 Surge 且配置了有效 @chavy_boxjs_userCfgs.httpapi 时可用'
      )
    }
    if (useHttpApi) {
      const runOpts = { timeout: opts.timeout }
      const resp = await $.runScript(script_text, runOpts)
      return $.toObj(resp) ?? { output: resp }
    } else {
      const timeoutSec = Number(opts.timeout) > 0 ? Number(opts.timeout) : 20
      let finished = false
      let timer = null
      $eval_env.request = $request
      $eval_env.cached_logs = []
      console.cloned_log = console.log
      try {
        const result = await new Promise((resolve) => {
          const finish = (val) => {
            if (finished) return
            finished = true
            if (timer) clearTimeout(timer)
            resolve(val)
          }
          $eval_env.resolve = finish
          // 避免被执行脚本误认为是 rewrite 环境
          // 所以需要 `$request = undefined`
          $request = undefined
          // 重写 console.log, 把日志记录到 $eval_env.cached_logs
          console.log = (...args) => {
            console.cloned_log(...args)
            $eval_env.cached_logs.push(
              args
                .map((item) =>
                  typeof item === 'object' && item !== null
                    ? $.toStr(item) || String(item)
                    : String(item)
                )
                .join(' ')
            )
          }
          timer = setTimeout(() => {
            $eval_env.cached_logs.push(
              `[BoxJs] 脚本执行超时 (${timeoutSec}s)，未检测到 $done() 调用`
            )
            finish({ timeout: true })
          }, timeoutSec * 1000)
          // 重写脚本内的 $done, 调用 $done() 即是调用 $eval_env.resolve()
          script_text = script_text.replace(/\$done/g, '$eval_env.resolve')
          script_text = script_text.replace(/\$\.done/g, '$eval_env.resolve')
          try {
            eval(script_text)
          } catch (e) {
            $eval_env.cached_logs.push(e && e.stack ? e.stack : String(e))
            finish({ error: e && e.message ? e.message : String(e) })
          }
        })
        return {
          result,
          output: $eval_env.cached_logs.join('\n')
        }
      } finally {
        if (timer) clearTimeout(timer)
        // 还原 console.log
        console.log = console.cloned_log
        // 还原 $request
        $request = $eval_env.request
      }
    }
  } finally {
    $.isMute = prevMute
  }
}

async function apiRunScript() {
  const opts = $.toObj($request.body)
  $.json = await runScriptCore(opts)
}

async function surgeApiCore(opts) {
  opts = Object.assign({}, opts || {})
  const httpapi = $.getdata('@chavy_boxjs_userCfgs.httpapi')
  const ishttpapi = /.*?@.*?:[0-9]+/.test(httpapi)
  if (
    !$.isSurge() ||
    $.isLoon() ||
    $.isShadowrocket() ||
    $.isStash() ||
    !ishttpapi
  ) {
    throw new Error(
      '仅在 Surge 环境且正确配置 @chavy_boxjs_userCfgs.httpapi 时可用'
    )
  }
  const [key, prefix] = httpapi.split('@')
  const cleanPath = String(opts.url || opts.path || '').replace(/^\/+/, '')
  const method = String(opts.method || 'GET').toLowerCase()
  const reqOpts = {
    url: `http://${prefix}/${cleanPath}`,
    headers: {
      'X-Key': key,
      Accept: 'application/json, text/plain, */*'
    }
  }
  if (opts.body !== undefined && opts.body !== null) {
    reqOpts.body =
      typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)
    reqOpts.headers['Content-Type'] = 'application/json'
  }
  return await new Promise((resolve, reject) => {
    const fn = $[method] || $.post
    if (fn === $.post && method !== 'post') {
      reqOpts.method = method
    }
    fn.call($, reqOpts, (err, _, resp) => {
      if (err) {
        reject(new Error(typeof err === 'string' ? err : err.message || String(err)))
        return
      }
      const parsed = $.toObj(resp)
      resolve(parsed !== null ? parsed : { raw: resp })
    })
  })
}

async function apiSurge() {
  const opts = $.toObj($request.body)
  const httpapi = $.getdata('@chavy_boxjs_userCfgs.httpapi')
  const ishttpapi = /.*?@.*?:[0-9]+/.test(httpapi)
  if (
    $.isSurge() &&
    !$.isLoon() &&
    !$.isShadowrocket() &&
    !$.isStash() &&
    ishttpapi
  ) {
    $.json = await surgeApiCore(opts)
  }
}

async function apiSaveData() {
  const { key: dataKey, val: dataVal } = $.toObj($request.body)
  $.setdata(dataVal, dataKey)
  $.json = {
    key: dataKey,
    val: $.getdata(dataKey)
  }
}

/**
 * ===================================
 * 工具类函数
 * ===================================
 */

function reloadAppSubCache(url) {
  // 仅刷新 http(s) 远程订阅；粘贴导入的订阅无远程地址，跳过刷新保留已有缓存
  if (!url || !/^https?:\/\//i.test(url)) {
    return Promise.resolve()
  }
  // 地址后面拼时间缀, 避免 GET 缓存
  const requrl = `${url}${
    url.includes('?') ? '&' : '?'
  }_=${new Date().getTime()}`
  return $.http.get(requrl).then((resp) => {
    try {
      const subcaches = getAppSubCaches()
      subcaches[url] = $.toObj(resp.body)
      subcaches[url].updateTime = new Date()
      // 仅缓存存在 id 的订阅
      Object.keys(subcaches).forEach((key) => {
        if (!subcaches[key].hasOwnProperty('id')) {
          delete subcaches[key]
        }
      })
      $.setjson(subcaches, $.KEY_app_subCaches)
      $.log(`更新订阅, 成功! ${url}`)
    } catch (e) {
      $.logErr(e)
      $.log(`更新订阅, 失败! ${url}`)
    }
  })
}

function update(obj, path, value) {
  const keys = path.split('.')
  let current = obj

  for (let i = 0; i < keys.length - 1; i++) {
    if (!current[keys[i]]) {
      current[keys[i]] = {}
    }
    current = current[keys[i]]
  }

  current[keys[keys.length - 1]] = value
}

// 自定义并发控制函数
async function limitConcurrency(tasks, limit) {
  const results = [];
  const executing = [];

  for (const task of tasks) {
    const promise = task(); // 执行任务
    results.push(promise);

    if (executing.length >= limit) {
      await Promise.race(executing);
    }

    executing.push(promise);
    promise.then(() => {
      const index = executing.indexOf(promise);
      if (index !== -1) executing.splice(index, 1);
    }).catch(() => {
      const index = executing.indexOf(promise);
      if (index !== -1) executing.splice(index, 1);
    });
  }

  return Promise.all(results);
}

async function reloadAppSubCaches() {
  $.msg($.name, '更新订阅: 开始!');
  const reloadActs = [];
  const usercfgs = getUserCfgs();
  
  // 收集所有任务（函数形式）
  usercfgs.appsubs.forEach((sub) => {
    reloadActs.push(() => reloadAppSubCache(sub.url)); // 存储函数而不是立即执行的 Promise
  });

  // 使用并发限制执行任务
  await limitConcurrency(reloadActs, 20); // 限制并发数为 20

  $.log(`全部订阅, 完成!`);
  const endTime = new Date().getTime();
  const costTime = (endTime - $.startTime) / 1000;
  $.msg($.name, `更新订阅: 完成! 🕛 ${costTime} 秒`);
}

function upgradeUserData() {
  const usercfgs = getUserCfgs()
  // 如果存在`usercfgs.appsubCaches`则需要升级数据
  const isNeedUpgrade = !!usercfgs.appsubCaches
  if (isNeedUpgrade) {
    // 迁移订阅缓存至独立的持久化空间
    $.setjson(usercfgs.appsubCaches, $.KEY_app_subCaches)
    // 移除用户偏好中的订阅缓存
    delete usercfgs.appsubCaches
    usercfgs.appsubs.forEach((sub) => {
      delete sub._raw
      delete sub.apps
      delete sub.isErr
      delete sub.updateTime
    })
  }
  if (isNeedUpgrade) {
    $.setjson(usercfgs, $.KEY_usercfgs)
  }
}

/**
 * 升级备份数据
 *
 * 升级前: 把所有备份都存到一个持久化空间
 * 升级后: 把每个备份都独立存到一个空间, `$.KEY_backups` 仅记录必要的数据索引
 */
function upgradeGlobalBaks() {
  let oldbaks = $.getdata($.KEY_globalBaks)
  let newbaks = $.getjson($.KEY_backups, [])
  const isEmpty = (bak) => [undefined, null, ''].includes(bak)
  const isExistsInNew = (backupId) => newbaks.find((bak) => bak.id === backupId)

  // 存在旧备份数据时, 升级备份数据格式
  if (!isEmpty(oldbaks)) {
    oldbaks = JSON.parse(oldbaks)
    oldbaks.forEach((bak) => {
      if (isEmpty(bak)) return
      if (isEmpty(bak.bak)) return
      if (isExistsInNew(bak.id)) return

      console.log(`正在迁移: ${bak.name}`)
      const backupId = bak.id
      const backupData = bak.bak

      // 删除旧的备份数据, 仅保留索引信息
      delete bak.bak
      newbaks.push(bak)

      // 提取旧备份数据, 存入独立的持久化空间
      $.setjson(backupData, backupId)
    })
    $.setjson(newbaks, $.KEY_backups)
  }

  // 清空所有旧备份的数据
  $.setdata('', $.KEY_globalBaks)
}

function updateCurSesssions(appId, data) {
  if (!appId) {
    console.log(`[updateCurSesssions] 跳过! 没有指定 appId!`)
    return
  }

  const curSessions = getCurSessions()
  const curSessionId = curSessions[appId]
  if (!curSessionId) {
    console.log(
      `[updateCurSesssions] 跳过! 应用 [${appId}] 找不到当前会话, 请先应用会话!`
    )
    return
  }

  const sessions = getAppSessions()
  const session = sessions.find((session) => session.id === curSessionId)
  if (!session) {
    console.log(
      `[updateCurSesssions] 跳过! 应用 [${appId}] 找不到当前会话, 请先应用会话!`
    )
    return
  }

  session.datas = data
  $.setjson(sessions, $.KEY_sessions)
}

function uuidv4() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function getAllAppEntries() {
  const entries = []
  const usercfgs = getUserCfgs()
  const appSubCaches = getAppSubCaches()
  const favSet = new Set(Array.isArray(usercfgs.favapps) ? usercfgs.favapps : [])
  const curSessions = getCurSessions()

  getSystemApps().forEach((app) => {
    entries.push({
      app,
      isSystem: true,
      subId: 'system',
      subUrl: null,
      subName: '内置应用',
      subEnable: true,
      isFav: favSet.has(app.id),
      curSessionId: curSessions[app.id] || null
    })
  })

  ;(usercfgs.appsubs || []).forEach((sub) => {
    if (!sub || !sub.url) return
    const subcache = appSubCaches[sub.url]
    if (subcache && Array.isArray(subcache.apps)) {
      subcache.apps.forEach((app) => {
        entries.push({
          app,
          isSystem: false,
          subId: sub.id || subcache.id || sub.url,
          subUrl: sub.url,
          subName: subcache.name || sub.id || sub.url,
          subEnable: sub.enable !== false,
          isFav: favSet.has(app.id),
          curSessionId: curSessions[app.id] || null
        })
      })
    }
  })

  return entries
}

function findAppEntryById(appId) {
  return getAllAppEntries().find((entry) => entry.app && entry.app.id === appId) || null
}

function normalizeStoreVal(key, val) {
  if (val === null || val === undefined) return ''
  if (/^@/.test(key)) return val
  if (typeof val === 'string') return val
  if (typeof val === 'object') return JSON.stringify(val)
  return String(val)
}

/**
 * ===================================
 * MCP (Model Context Protocol) 服务端
 * Streamable HTTP (Stateless JSON-RPC 2.0)
 * 端点: POST /mcp
 * ===================================
 */

function mcpJsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id, result }
}

function mcpJsonRpcError(id, code, message, data) {
  const err = { code, message }
  if (data !== undefined) err.data = data
  return { jsonrpc: '2.0', id: id === undefined ? null : id, error: err }
}

function getMcpTools() {
  return [
    // ===== 系统与配置 =====
    {
      name: 'boxjs_get_info',
      description:
        '获取 BoxJs 运行环境信息与数据概览（代理客户端类型、版本、域名、应用/订阅/会话/备份数量统计）',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'boxjs_get_versions',
      description: '从远程获取 BoxJs 最新版本清单与更新说明（Release Notes），默认返回最近 5 个版本',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          limit: {
            type: 'number',
            description: '可选：返回最近版本条数（默认 5；传 0 返回全部）'
          }
        },
        additionalProperties: false
      }
    },
    {
      name: 'boxjs_get_user_cfgs',
      description:
        '读取 BoxJs 用户偏好配置（chavy_boxjs_userCfgs），含收藏应用、订阅列表、查看键、httpapi、http_backend、主题与通知设置等',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'boxjs_update_user_cfg',
      description:
        '按路径更新 BoxJs 用户偏好配置（chavy_boxjs_userCfgs），如 path="isMute", val=true 或 path="favapps", val=["BoxSetting"]',
      annotations: { idempotentHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description:
              '配置字段路径（支持点号嵌套，如 "isMute"、"theme"、"httpapi"、"viewkeys"，也可带 "usercfgs." 前缀）'
          },
          val: {
            description: '要写入的新值（支持任意 JSON 类型，包括 false、0、空字符串、数组、对象）'
          }
        },
        required: ['path', 'val']
      }
    },

    // ===== 持久化数据 (KV) =====
    {
      name: 'boxjs_get_data',
      description:
        '读取一个或多个持久化存储键的值，支持 BoxJs 的 @rootKey.nestedPath 嵌套路径语法',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: '单个数据键名' },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description: '多个数据键名数组（与 key 二选一）'
          }
        }
      }
    },
    {
      name: 'boxjs_set_data',
      description:
        '写入一个或多个持久化存储键值对，支持 @rootKey.nestedPath 嵌套路径；传入 appId 时会同步更新该应用的当前关联会话',
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: '单个数据键名（与 items 二选一）' },
          val: {
            description:
              '单个数据值；当 key 为 @arrKey.index 且 val 为 null 时会删除对应数组元素'
          },
          items: {
            type: 'array',
            description: '批量写入列表 [{ key, val }]',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                val: {}
              },
              required: ['key']
            }
          },
          appId: {
            type: 'string',
            description: '可选：应用 ID，提供后会同步更新该应用当前关联会话的数据'
          }
        }
      }
    },
    {
      name: 'boxjs_delete_data',
      description:
        '清空或删除一个或多个持久化存储键（普通键置空字符串，@arrayKey.index 删除数组对应项）',
      annotations: { destructiveHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          key: { type: 'string', description: '单个数据键名' },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description: '多个数据键名数组'
          }
        }
      }
    },
    {
      name: 'boxjs_get_all_datas',
      description:
        '分页读取 BoxJs 跟踪的持久化数据（内置应用、订阅应用及 gist_cache_key 中的键），默认最多返回 50 条并对超长值做截断预览；读取完整值请用 boxjs_get_data',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          keyword: {
            type: 'string',
            description: '可选：按 key 名不区分大小写模糊过滤'
          },
          onlyNonEmpty: {
            type: 'boolean',
            description: '可选：仅返回非空值（默认 false）'
          },
          includeValues: {
            type: 'boolean',
            description: '可选：是否包含值内容，false 时仅返回键名列表以节省上下文（默认 true）'
          },
          maxValueLength: {
            type: 'number',
            description: '可选：字符串值最大预览字符数，超出截断（默认 200；传 0 不截断）'
          },
          limit: {
            type: 'number',
            description: '可选：分页每页条数（默认 50；传 0 不限制）'
          },
          offset: {
            type: 'number',
            description: '可选：分页偏移量（默认 0）'
          }
        }
      }
    },

    // ===== 应用管理 =====
    {
      name: 'boxjs_list_apps',
      description:
        '分页列出已安装应用摘要（含内置应用与订阅应用），支持按关键词、订阅、收藏状态筛选',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          keyword: {
            type: 'string',
            description: '可选：匹配应用 id / name / author / desc'
          },
          subId: { type: 'string', description: '可选：仅列出指定订阅 ID 的应用' },
          subUrl: { type: 'string', description: '可选：仅列出指定订阅 URL 的应用' },
          favOnly: {
            type: 'boolean',
            description: '可选：仅列出已收藏的应用（默认 false）'
          },
          includeSystem: {
            type: 'boolean',
            description: '可选：是否包含内置应用（默认 true）'
          },
          limit: {
            type: 'number',
            description: '可选：分页每页条数（默认 50；传 0 不限制）'
          },
          offset: {
            type: 'number',
            description: '可选：分页偏移量（默认 0）'
          }
        }
      }
    },
    {
      name: 'boxjs_get_app',
      description:
        '获取指定应用的完整定义、实时配置项与数据值、脚本列表、已保存会话及当前激活会话',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: '应用 ID' }
        },
        required: ['appId']
      }
    },
    {
      name: 'boxjs_clear_app_data',
      description: '清空指定应用的全部或部分持久化数据键',
      annotations: { destructiveHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: '应用 ID' },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description: '可选：仅清空指定的键；省略则清空该应用所有 keys 与 settings 对应键'
          }
        },
        required: ['appId']
      }
    },
    {
      name: 'boxjs_toggle_fav_app',
      description: '收藏或取消收藏指定应用',
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: '应用 ID' },
          fav: {
            type: 'boolean',
            description: '可选：true 收藏，false 取消收藏；省略则自动反转当前状态'
          }
        },
        required: ['appId']
      }
    },

    // ===== 订阅管理 =====
    {
      name: 'boxjs_list_subs',
      description: '列出所有应用订阅及其缓存元信息（名称、作者、应用数、更新时间、是否为本地粘贴订阅）',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          includeApps: {
            type: 'boolean',
            description: '可选：是否在每个订阅下附带应用 id/name 列表（默认 false）'
          }
        }
      }
    },
    {
      name: 'boxjs_add_sub',
      description: '添加远程 BoxJs 应用订阅 URL 并立即拉取缓存',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '订阅 JSON 的 http(s) 地址' },
          id: { type: 'string', description: '可选：订阅 ID，省略则自动生成 UUID' },
          enable: { type: 'boolean', description: '可选：是否启用（默认 true）' }
        },
        required: ['url']
      }
    },
    {
      name: 'boxjs_add_sub_raw',
      description:
        '直接通过 JSON 内容添加本地订阅（无需远程 URL），需包含 id 与 apps 数组',
      inputSchema: {
        type: 'object',
        properties: {
          json: {
            type: 'string',
            description: '订阅 JSON 字符串（与 subscription 二选一）'
          },
          subscription: {
            type: 'object',
            description: '订阅 JSON 对象，包含 id、name、apps 等字段（与 json 二选一）'
          },
          id: { type: 'string', description: '可选：覆盖订阅 ID' },
          name: { type: 'string', description: '可选：覆盖订阅名称' }
        }
      }
    },
    {
      name: 'boxjs_reload_sub',
      description: '刷新指定远程订阅缓存；不传参数时刷新全部远程订阅（粘贴订阅自动跳过）',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '可选：要刷新的订阅 URL' },
          id: { type: 'string', description: '可选：要刷新的订阅 ID' }
        }
      }
    },
    {
      name: 'boxjs_delete_sub',
      description: '按 url 或 id 删除应用订阅',
      annotations: { destructiveHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '订阅 URL（与 id 二选一）' },
          id: { type: 'string', description: '订阅 ID（与 url 二选一）' },
          removeCache: {
            type: 'boolean',
            description: '可选：是否同时删除 appSubCaches 中对应缓存（默认 false）'
          }
        }
      }
    },

    // ===== 会话管理 (多账号切换) =====
    {
      name: 'boxjs_list_sessions',
      description:
        '列出已保存的应用会话及当前激活会话映射（curSessions），默认返回精简摘要，需查看具体键值时传 includeDatas=true',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: '可选：仅列出指定应用的会话' },
          includeDatas: {
            type: 'boolean',
            description: '可选：是否包含每个会话的具体 datas 内容（默认 false）'
          },
          limit: {
            type: 'number',
            description: '可选：分页每页条数（默认 50；传 0 不限制）'
          },
          offset: {
            type: 'number',
            description: '可选：分页偏移量（默认 0）'
          }
        }
      }
    },
    {
      name: 'boxjs_save_session',
      description:
        '为指定应用新建一个会话快照；未传 datas 时自动快照该应用当前持久化数据',
      inputSchema: {
        type: 'object',
        properties: {
          appId: { type: 'string', description: '应用 ID' },
          name: { type: 'string', description: '可选：会话名称，省略则自动命名为 "会话 N"' },
          enable: { type: 'boolean', description: '可选：是否启用（默认 true）' },
          datas: {
            type: 'array',
            description: '可选：自定义会话数据 [{ key, val }]，省略则读取应用当前实时数据',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                val: {}
              },
              required: ['key']
            }
          }
        },
        required: ['appId']
      }
    },
    {
      name: 'boxjs_update_session',
      description: '修改已有会话的名称、启用状态或数据内容',
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: '会话 ID' },
          name: { type: 'string', description: '可选：新会话名称' },
          enable: { type: 'boolean', description: '可选：是否启用' },
          datas: {
            type: 'array',
            description: '可选：替换会话数据 [{ key, val }]',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                val: {}
              },
              required: ['key']
            }
          }
        },
        required: ['sessionId']
      }
    },
    {
      name: 'boxjs_delete_session',
      description: '删除指定应用会话（若该会话为当前关联会话会同步解除关联）',
      annotations: { destructiveHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: '会话 ID' }
        },
        required: ['sessionId']
      }
    },
    {
      name: 'boxjs_apply_session',
      description:
        '应用（切换）指定会话到实时持久化存储：mode="link" 为关联使用（记录到 curSessions），mode="use" 为仅使用（写入数据并取消关联）',
      inputSchema: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: '会话 ID' },
          mode: {
            type: 'string',
            enum: ['link', 'use'],
            description: '切换模式："link"（默认，关联使用）或 "use"（仅使用不关联）'
          }
        },
        required: ['sessionId']
      }
    },

    // ===== 全局备份 =====
    {
      name: 'boxjs_list_backups',
      description: '列出所有全局备份索引列表（id、name、env、version、createTime、tags）',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false }
    },
    {
      name: 'boxjs_get_backup',
      description:
        '读取指定全局备份内容，默认返回结构摘要（section="summary"）以避免 appSubCaches 过大，可按需指定区块读取',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          backupId: { type: 'string', description: '备份 ID' },
          section: {
            type: 'string',
            enum: [
              'summary',
              'datas',
              'sessions',
              'usercfgs',
              'curSessions',
              'appSubCaches',
              'all'
            ],
            description:
              '可选：返回区块，默认 "summary"（各区块统计与 dataKeys 列表）；传 "datas"/"sessions"/"usercfgs"/"curSessions"/"appSubCaches"/"all" 获取对应内容'
          }
        },
        required: ['backupId']
      }
    },
    {
      name: 'boxjs_save_backup',
      description: '创建当前 BoxJs 全量状态的全局备份（用户偏好、会话、订阅缓存与全部应用数据）',
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: '可选：备份名称' },
          id: { type: 'string', description: '可选：自定义备份 ID，省略则自动生成 UUID' }
        }
      }
    },
    {
      name: 'boxjs_update_backup',
      description: '重命名指定全局备份',
      inputSchema: {
        type: 'object',
        properties: {
          backupId: { type: 'string', description: '备份 ID' },
          name: { type: 'string', description: '新的备份名称' }
        },
        required: ['backupId', 'name']
      }
    },
    {
      name: 'boxjs_delete_backup',
      description: '删除指定全局备份及其持久化存储数据',
      annotations: { destructiveHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          backupId: { type: 'string', description: '备份 ID' }
        },
        required: ['backupId']
      }
    },
    {
      name: 'boxjs_revert_backup',
      description: '从指定全局备份还原 BoxJs 全部配置、会话、订阅缓存与应用数据',
      annotations: { destructiveHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          backupId: { type: 'string', description: '备份 ID' }
        },
        required: ['backupId']
      }
    },
    {
      name: 'boxjs_import_backup',
      description: '导入一份外部全局备份 JSON 数据并添加到备份列表',
      inputSchema: {
        type: 'object',
        properties: {
          backup: {
            description: '全局备份内容（JSON 对象或 JSON 字符串）'
          },
          name: { type: 'string', description: '可选：备份名称' },
          id: { type: 'string', description: '可选：备份 ID，省略则自动生成 UUID' }
        },
        required: ['backup']
      }
    },

    // ===== 脚本执行与 Surge 控制 =====
    {
      name: 'boxjs_run_script',
      description:
        '在当前代理客户端环境中执行一段 JavaScript 脚本或远程脚本 URL，返回执行结果与 console.log 输出日志（脚本结束时应调用 $done()）',
      inputSchema: {
        type: 'object',
        properties: {
          script: {
            type: 'string',
            description: '内联 JavaScript 脚本源码（与 url 二选一）'
          },
          url: {
            type: 'string',
            description: '远程脚本的 http(s) URL（与 script 二选一）'
          },
          argument: {
            description: '可选：注入给脚本的 $argument 参数（字符串或对象）'
          },
          timeout: {
            type: 'number',
            description: '可选：执行超时时间（秒，默认 20）'
          },
          mode: {
            type: 'string',
            enum: ['auto', 'eval', 'httpapi'],
            description:
              '可选：执行引擎，"auto"（默认，Surge 配置有效 httpapi 时走 httpapi 否则走 eval）、"eval" 或 "httpapi"'
          }
        }
      }
    },
    {
      name: 'boxjs_surge_api',
      description:
        '调用 Surge HTTP-API（仅在 Surge 且配置了 @chavy_boxjs_userCfgs.httpapi 时可用），如 path="v1/policies"、"v1/requests/recent"、"v1/modules"',
      inputSchema: {
        type: 'object',
        properties: {
          method: {
            type: 'string',
            enum: ['GET', 'POST', 'PUT', 'DELETE'],
            description: 'HTTP 方法（默认 GET）'
          },
          path: {
            type: 'string',
            description: 'Surge HTTP-API 路径，如 "v1/policies"、"v1/modules"'
          },
          body: {
            description: '可选：请求体（JSON 对象或字符串）'
          }
        },
        required: ['path']
      }
    }
  ]
}

function getMcpResources() {
  return [
    {
      uri: 'boxjs://info',
      name: 'BoxJs 系统概览',
      description: '运行环境、版本号及各类数据统计',
      mimeType: 'application/json'
    },
    {
      uri: 'boxjs://apps',
      name: 'BoxJs 应用列表',
      description: '所有内置应用与订阅应用的摘要列表',
      mimeType: 'application/json'
    },
    {
      uri: 'boxjs://usercfgs',
      name: 'BoxJs 用户偏好',
      description: '当前 chavy_boxjs_userCfgs 配置',
      mimeType: 'application/json'
    },
    {
      uri: 'boxjs://sessions',
      name: 'BoxJs 会话列表',
      description: '全部已保存应用会话及当前激活映射',
      mimeType: 'application/json'
    },
    {
      uri: 'boxjs://backups',
      name: 'BoxJs 全局备份列表',
      description: '所有全局备份索引信息',
      mimeType: 'application/json'
    }
  ]
}

function getMcpResourceTemplates() {
  return [
    {
      uriTemplate: 'boxjs://app/{appId}',
      name: 'BoxJs 应用详情',
      description: '指定应用的完整配置、数据键实时值与会话信息',
      mimeType: 'application/json'
    },
    {
      uriTemplate: 'boxjs://data/{key}',
      name: 'BoxJs 持久化键值',
      description: '指定持久化键的当前值（支持 URL 编码的 @key.path）',
      mimeType: 'application/json'
    },
    {
      uriTemplate: 'boxjs://backup/{backupId}',
      name: 'BoxJs 全局备份详情',
      description: '指定全局备份的完整备份数据',
      mimeType: 'application/json'
    }
  ]
}

function getMcpToolHandlers() {
  return {
    boxjs_get_info() {
      const boxdata = getBoxData()
      const allApps = getAllAppEntries()
      return {
        env: boxdata.syscfgs.env,
        version: boxdata.syscfgs.version,
        versionType: boxdata.syscfgs.versionType,
        host: $.getdata($.KEY_boxjs_host) || getHost($request.url),
        counts: {
          sysApps: boxdata.sysapps.length,
          subscriptions: boxdata.usercfgs.appsubs.length,
          subscribedApps: allApps.filter((e) => !e.isSystem).length,
          totalApps: allApps.length,
          favApps: (boxdata.usercfgs.favapps || []).length,
          sessions: boxdata.sessions.length,
          backups: boxdata.globalbaks.length,
          trackedKeys: Object.keys(boxdata.datas).length
        }
      }
    },

    async boxjs_get_versions(args) {
      const resp = await $.http.get($.ver)
      const parsed = $.toObj(resp && resp.body)
      if (!parsed) {
        throw new Error('获取 BoxJs 版本清单失败')
      }
      if (Array.isArray(parsed.releases)) {
        const limit =
          args.limit === undefined || args.limit === null
            ? 5
            : Math.max(0, Number(args.limit) || 0)
        const releases =
          limit > 0 ? parsed.releases.slice(0, limit) : parsed.releases
        return {
          total: parsed.releases.length,
          returned: releases.length,
          releases
        }
      }
      return parsed
    },

    boxjs_get_user_cfgs() {
      return getUserCfgs()
    },

    boxjs_update_user_cfg(args) {
      if (!args.path || typeof args.path !== 'string') {
        throw new Error('缺少必填参数 path')
      }
      if (!Object.prototype.hasOwnProperty.call(args, 'val')) {
        throw new Error('缺少必填参数 val')
      }
      const cleanPath = args.path.replace(/^usercfgs\./, '')
      if (!cleanPath) {
        throw new Error('无效的配置路径 path')
      }
      const usercfgs = getUserCfgs()
      update(usercfgs, cleanPath, args.val)
      $.setjson(usercfgs, $.KEY_usercfgs)
      return { path: cleanPath, val: args.val }
    },

    boxjs_get_data(args) {
      if (Array.isArray(args.keys) && args.keys.length > 0) {
        const datas = {}
        args.keys.forEach((k) => {
          const v = $.getdata(k)
          datas[k] = v === undefined ? null : v
        })
        return { datas }
      }
      if (typeof args.key === 'string' && args.key.length > 0) {
        const v = $.getdata(args.key)
        return { key: args.key, val: v === undefined ? null : v }
      }
      throw new Error('请提供 key 或非空 keys 数组')
    },

    boxjs_set_data(args) {
      let items = []
      if (Array.isArray(args.items) && args.items.length > 0) {
        items = args.items
      } else if (typeof args.key === 'string' && args.key.length > 0) {
        items = [{ key: args.key, val: args.val }]
      } else {
        throw new Error('请提供 key 或非空 items 数组')
      }
      const written = []
      items.forEach((dat) => {
        if (!dat || typeof dat.key !== 'string' || !dat.key) return
        if (dat.val === null) {
          if (/^@[^.]+\.[^.]+$/.test(dat.key)) {
            dealKey(dat.key)
          } else {
            $.setdata('', dat.key)
          }
        } else {
          $.setdata(normalizeStoreVal(dat.key, dat.val), dat.key)
        }
        written.push({ key: dat.key, val: $.getdata(dat.key) })
      })
      if (args.appId) {
        const curSessions = getCurSessions()
        const curSessionId = curSessions[args.appId]
        if (curSessionId) {
          const sessions = getAppSessions()
          const session = sessions.find((s) => s && s.id === curSessionId)
          if (session) {
            const merged = Array.isArray(session.datas)
              ? session.datas.slice()
              : []
            written.forEach((w) => {
              const idx = merged.findIndex((d) => d && d.key === w.key)
              if (idx > -1) merged[idx] = { key: w.key, val: w.val }
              else merged.push({ key: w.key, val: w.val })
            })
            session.datas = merged
            $.setjson(sessions, $.KEY_sessions)
          }
        }
      }
      return { count: written.length, items: written }
    },

    boxjs_delete_data(args) {
      const keys = Array.isArray(args.keys)
        ? args.keys
        : typeof args.key === 'string' && args.key
          ? [args.key]
          : []
      if (keys.length === 0) {
        throw new Error('请提供 key 或非空 keys 数组')
      }
      keys.forEach((k) => {
        if (/^@[^.]+\.\d+$/.test(k)) {
          dealKey(k)
        } else {
          $.setdata('', k)
        }
      })
      return { deleted: keys }
    },

    boxjs_get_all_datas(args) {
      const boxdata = getBoxData()
      const kw = args.keyword ? String(args.keyword).toLowerCase() : ''
      const onlyNonEmpty = Boolean(args.onlyNonEmpty)
      const includeValues = args.includeValues !== false
      const maxLen =
        args.maxValueLength === undefined || args.maxValueLength === null
          ? 200
          : Math.max(0, Number(args.maxValueLength) || 0)
      const limit =
        args.limit === undefined || args.limit === null
          ? 50
          : Math.max(0, Number(args.limit) || 0)
      const offset = Math.max(0, Number(args.offset) || 0)

      const matchedKeys = Object.keys(boxdata.datas).filter((k) => {
        if (kw && !k.toLowerCase().includes(kw)) return false
        const v = boxdata.datas[k]
        if (onlyNonEmpty && (v === null || v === undefined || v === '')) {
          return false
        }
        return true
      })
      const total = matchedKeys.length
      const pageKeys =
        limit > 0 ? matchedKeys.slice(offset, offset + limit) : matchedKeys.slice(offset)
      const hasMore = offset + pageKeys.length < total

      if (!includeValues) {
        return { total, offset, returned: pageKeys.length, hasMore, keys: pageKeys }
      }
      const datas = {}
      pageKeys.forEach((k) => {
        const v = boxdata.datas[k]
        if (maxLen > 0 && typeof v === 'string' && v.length > maxLen) {
          datas[k] = `${v.slice(0, maxLen)}...(truncated, total ${v.length} chars)`
        } else {
          datas[k] = v
        }
      })
      return { total, offset, returned: pageKeys.length, hasMore, datas }
    },

    boxjs_list_apps(args) {
      const kw = args.keyword ? String(args.keyword).toLowerCase() : ''
      const includeSystem = args.includeSystem !== false
      const favOnly = Boolean(args.favOnly)
      const limit =
        args.limit === undefined || args.limit === null
          ? 50
          : Math.max(0, Number(args.limit) || 0)
      const offset = Math.max(0, Number(args.offset) || 0)
      const entries = getAllAppEntries().filter((entry) => {
        if (!includeSystem && entry.isSystem) return false
        if (favOnly && !entry.isFav) return false
        if (args.subId && entry.subId !== args.subId) return false
        if (args.subUrl && entry.subUrl !== args.subUrl) return false
        if (kw) {
          const a = entry.app
          const hay = [
            a.id,
            a.name,
            a.author,
            a.desc,
            Array.isArray(a.descs) ? a.descs.join(' ') : ''
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
          if (!hay.includes(kw)) return false
        }
        return true
      })
      const total = entries.length
      const page =
        limit > 0 ? entries.slice(offset, offset + limit) : entries.slice(offset)
      return {
        total,
        offset,
        returned: page.length,
        hasMore: offset + page.length < total,
        apps: page.map((e) => ({
          id: e.app.id,
          name: e.app.name,
          author: e.app.author || null,
          repo: e.app.repo || null,
          isSystem: e.isSystem,
          subId: e.subId,
          subUrl: e.subUrl,
          subName: e.subName,
          subEnable: e.subEnable,
          isFav: e.isFav,
          keysCount: Array.isArray(e.app.keys) ? e.app.keys.length : 0,
          settingsCount: Array.isArray(e.app.settings) ? e.app.settings.length : 0,
          scriptsCount:
            (Array.isArray(e.app.scripts) ? e.app.scripts.length : 0) +
            (e.app.script ? 1 : 0),
          curSessionId: e.curSessionId
        }))
      }
    },

    boxjs_get_app(args) {
      if (!args.appId) throw new Error('缺少必填参数 appId')
      const entry = findAppEntryById(args.appId)
      if (!entry) throw new Error(`未找到应用: ${args.appId}`)
      const app = entry.app
      const datas = getAppDatas(app)
      const sessions = getAppSessions()
        .filter((s) => s && s.appId === app.id)
        .map((s) => ({
          id: s.id,
          name: s.name,
          enable: s.enable,
          createTime: s.createTime,
          datasCount: Array.isArray(s.datas) ? s.datas.length : 0
        }))
      return {
        id: app.id,
        name: app.name,
        author: app.author || null,
        repo: app.repo || null,
        desc: app.desc || null,
        descs: app.descs || null,
        isSystem: entry.isSystem,
        subId: entry.subId,
        subUrl: entry.subUrl,
        subName: entry.subName,
        isFav: entry.isFav,
        curSessionId: entry.curSessionId,
        keys: app.keys || [],
        settings: app.settings || [],
        script: app.script || null,
        scripts: app.scripts || [],
        datas,
        sessions
      }
    },

    boxjs_clear_app_data(args) {
      if (!args.appId) throw new Error('缺少必填参数 appId')
      const entry = findAppEntryById(args.appId)
      if (!entry) throw new Error(`未找到应用: ${args.appId}`)
      const app = entry.app
      const appKeys = new Set()
      if (Array.isArray(app.keys)) app.keys.forEach((k) => appKeys.add(k))
      if (Array.isArray(app.settings)) {
        app.settings.forEach((s) => s && s.id && appKeys.add(s.id))
      }
      const targetKeys =
        Array.isArray(args.keys) && args.keys.length > 0
          ? args.keys.filter((k) => appKeys.has(k))
          : Array.from(appKeys)
      targetKeys.forEach((k) => $.setdata('', k))
      return { appId: app.id, clearedKeys: targetKeys }
    },

    boxjs_toggle_fav_app(args) {
      if (!args.appId) throw new Error('缺少必填参数 appId')
      const usercfgs = getUserCfgs()
      const favapps = Array.isArray(usercfgs.favapps)
        ? usercfgs.favapps.slice()
        : []
      const idx = favapps.indexOf(args.appId)
      const targetFav =
        typeof args.fav === 'boolean' ? args.fav : idx === -1
      if (targetFav && idx === -1) {
        favapps.push(args.appId)
      } else if (!targetFav && idx > -1) {
        favapps.splice(idx, 1)
      }
      usercfgs.favapps = favapps
      $.setjson(usercfgs, $.KEY_usercfgs)
      return { appId: args.appId, isFav: targetFav, favapps }
    },

    boxjs_list_subs(args) {
      const usercfgs = getUserCfgs()
      const appSubCaches = getAppSubCaches()
      const includeApps = Boolean(args.includeApps)
      const subs = (usercfgs.appsubs || []).map((sub) => {
        const cache = appSubCaches[sub.url] || null
        const isRaw = !/^https?:\/\//i.test(sub.url || '')
        const item = {
          id: sub.id || (cache && cache.id) || sub.url,
          url: sub.url,
          enable: sub.enable !== false,
          isRaw,
          name: (cache && cache.name) || null,
          author: (cache && cache.author) || null,
          repo: (cache && cache.repo) || null,
          updateTime: (cache && cache.updateTime) || null,
          cached: Boolean(cache),
          appCount:
            cache && Array.isArray(cache.apps) ? cache.apps.length : 0
        }
        if (includeApps && cache && Array.isArray(cache.apps)) {
          item.apps = cache.apps.map((a) => ({ id: a.id, name: a.name }))
        }
        return item
      })
      return { total: subs.length, subs }
    },

    async boxjs_add_sub(args) {
      if (!args.url || typeof args.url !== 'string') {
        throw new Error('缺少必填参数 url')
      }
      const usercfgs = getUserCfgs()
      const existing = usercfgs.appsubs.find((s) => s && s.url === args.url)
      const sub = existing || {
        id: args.id || uuidv4(),
        url: args.url,
        enable: args.enable !== false
      }
      if (!existing) {
        usercfgs.appsubs.push(sub)
        $.setjson(usercfgs, $.KEY_usercfgs)
      }
      await reloadAppSubCache(sub.url)
      const cache = getAppSubCaches()[sub.url] || null
      return {
        id: sub.id,
        url: sub.url,
        enable: sub.enable,
        cached: Boolean(cache),
        name: (cache && cache.name) || null,
        appCount: cache && Array.isArray(cache.apps) ? cache.apps.length : 0
      }
    },

    boxjs_add_sub_raw(args) {
      const res = addAppSubRawCore(args)
      if (!res.ok) throw new Error(res.message)
      return { id: res.id, name: res.name, appCount: res.appCount }
    },

    async boxjs_reload_sub(args) {
      const usercfgs = getUserCfgs()
      if (args.url || args.id) {
        const matched = usercfgs.appsubs.find(
          (s) => s && (s.url === args.url || s.id === args.id)
        )
        const targetUrl = args.url || (matched && matched.url)
        if (!targetUrl) {
          throw new Error(`未找到订阅: ${args.id || args.url}`)
        }
        if (!/^https?:\/\//i.test(targetUrl)) {
          return {
            url: targetUrl,
            skipped: true,
            reason: '粘贴导入的本地订阅无远程地址，已跳过刷新'
          }
        }
        await reloadAppSubCache(targetUrl)
        const cache = getAppSubCaches()[targetUrl] || null
        return {
          url: targetUrl,
          reloaded: true,
          cached: Boolean(cache),
          appCount: cache && Array.isArray(cache.apps) ? cache.apps.length : 0,
          updateTime: (cache && cache.updateTime) || null
        }
      }
      await reloadAppSubCaches()
      return {
        reloadedAll: true,
        subCount: usercfgs.appsubs.length
      }
    },

    boxjs_delete_sub(args) {
      if (!args.url && !args.id) {
        throw new Error('请提供 url 或 id')
      }
      const usercfgs = getUserCfgs()
      const removed = []
      usercfgs.appsubs = usercfgs.appsubs.filter((e) => {
        if (!e) return false
        const hit =
          (args.url && e.url === args.url) || (args.id && e.id === args.id)
        if (hit) removed.push(e)
        return !hit
      })
      $.setjson(usercfgs, $.KEY_usercfgs)
      if (args.removeCache && removed.length > 0) {
        const subcaches = getAppSubCaches()
        removed.forEach((r) => {
          if (r.url) delete subcaches[r.url]
        })
        $.setjson(subcaches, $.KEY_app_subCaches)
      }
      return {
        removedCount: removed.length,
        removed,
        remainingCount: usercfgs.appsubs.length
      }
    },

    boxjs_list_sessions(args) {
      const includeDatas = Boolean(args.includeDatas)
      const limit =
        args.limit === undefined || args.limit === null
          ? 50
          : Math.max(0, Number(args.limit) || 0)
      const offset = Math.max(0, Number(args.offset) || 0)
      let sessions = getAppSessions()
      if (args.appId) {
        sessions = sessions.filter((s) => s && s.appId === args.appId)
      }
      const total = sessions.length
      const page =
        limit > 0 ? sessions.slice(offset, offset + limit) : sessions.slice(offset)
      const curSessions = getCurSessions()
      return {
        curSessions: args.appId
          ? { [args.appId]: curSessions[args.appId] || null }
          : curSessions,
        total,
        offset,
        returned: page.length,
        hasMore: offset + page.length < total,
        sessions: includeDatas
          ? page
          : page.map((s) => ({
              id: s.id,
              name: s.name,
              appId: s.appId,
              appName: s.appName,
              enable: s.enable,
              createTime: s.createTime,
              datasCount: Array.isArray(s.datas) ? s.datas.length : 0
            }))
      }
    },

    boxjs_save_session(args) {
      if (!args.appId) throw new Error('缺少必填参数 appId')
      const entry = findAppEntryById(args.appId)
      const sessions = getAppSessions()
      const existingForApp = sessions.filter((s) => s && s.appId === args.appId)
      let datas = Array.isArray(args.datas) ? args.datas : null
      if (!datas) {
        if (!entry) {
          throw new Error(`未找到应用 ${args.appId}，且未手动提供 datas`)
        }
        const liveMap = getAppDatas(entry.app)
        datas = Object.keys(liveMap).map((key) => ({
          key,
          val: liveMap[key] === null || liveMap[key] === undefined ? '' : liveMap[key]
        }))
      }
      const session = {
        id: uuidv4(),
        name: args.name || `会话 ${existingForApp.length + 1}`,
        appId: args.appId,
        appName: (entry && entry.app.name) || args.appId,
        enable: args.enable !== false,
        createTime: new Date(),
        datas
      }
      sessions.push(session)
      $.setjson(sessions, $.KEY_sessions)
      return session
    },

    boxjs_update_session(args) {
      if (!args.sessionId) throw new Error('缺少必填参数 sessionId')
      const sessions = getAppSessions()
      const session = sessions.find((s) => s && s.id === args.sessionId)
      if (!session) throw new Error(`未找到会话: ${args.sessionId}`)
      if (typeof args.name === 'string') session.name = args.name
      if (typeof args.enable === 'boolean') session.enable = args.enable
      if (Array.isArray(args.datas)) {
        session.datas = args.datas.map((d) => ({
          key: d.key,
          val: d.val === null || d.val === undefined ? '' : d.val
        }))
      }
      $.setjson(sessions, $.KEY_sessions)
      return session
    },

    boxjs_delete_session(args) {
      if (!args.sessionId) throw new Error('缺少必填参数 sessionId')
      const sessions = getAppSessions()
      const idx = sessions.findIndex((s) => s && s.id === args.sessionId)
      if (idx === -1) throw new Error(`未找到会话: ${args.sessionId}`)
      const [removed] = sessions.splice(idx, 1)
      $.setjson(sessions, $.KEY_sessions)
      const curSessions = getCurSessions()
      if (removed && curSessions[removed.appId] === args.sessionId) {
        delete curSessions[removed.appId]
        $.setjson(curSessions, $.KEY_cursessions)
      }
      return {
        deletedSessionId: args.sessionId,
        remainingCount: sessions.length
      }
    },

    boxjs_apply_session(args) {
      if (!args.sessionId) throw new Error('缺少必填参数 sessionId')
      const mode = args.mode === 'use' ? 'use' : 'link'
      const sessions = getAppSessions()
      const session = sessions.find((s) => s && s.id === args.sessionId)
      if (!session) throw new Error(`未找到会话: ${args.sessionId}`)
      const appliedKeys = []
      ;(session.datas || []).forEach((dat) => {
        if (!dat || !dat.key) return
        $.setdata(normalizeStoreVal(dat.key, dat.val), dat.key)
        appliedKeys.push(dat.key)
      })
      const curSessions = getCurSessions()
      if (mode === 'link') {
        curSessions[session.appId] = session.id
      } else {
        delete curSessions[session.appId]
      }
      $.setjson(curSessions, $.KEY_cursessions)
      return {
        sessionId: session.id,
        sessionName: session.name,
        appId: session.appId,
        mode,
        appliedKeys
      }
    },

    boxjs_list_backups() {
      const backups = getGlobalBaks()
      return { total: backups.length, backups }
    },

    boxjs_get_backup(args) {
      if (!args.backupId) throw new Error('缺少必填参数 backupId')
      const backups = getGlobalBaks()
      const meta = backups.find((b) => b && b.id === args.backupId) || null
      const data = $.getjson(args.backupId, null)
      if (!meta && !data) {
        throw new Error(`未找到全局备份: ${args.backupId}`)
      }
      const section = args.section || 'summary'
      if (!data || typeof data !== 'object' || section === 'all') {
        return { backup: meta, section, data }
      }
      const {
        chavy_boxjs_sysCfgs,
        chavy_boxjs_sysApps,
        chavy_boxjs_sessions,
        chavy_boxjs_userCfgs,
        chavy_boxjs_cur_sessions,
        chavy_boxjs_app_subCaches,
        ...datas
      } = data
      if (section === 'datas') return { backup: meta, section, datas }
      if (section === 'sessions') {
        return { backup: meta, section, sessions: chavy_boxjs_sessions || [] }
      }
      if (section === 'usercfgs') {
        return { backup: meta, section, usercfgs: chavy_boxjs_userCfgs || null }
      }
      if (section === 'curSessions') {
        return {
          backup: meta,
          section,
          curSessions: chavy_boxjs_cur_sessions || {}
        }
      }
      if (section === 'appSubCaches') {
        return {
          backup: meta,
          section,
          appSubCaches: chavy_boxjs_app_subCaches || {}
        }
      }
      const dataKeys = Object.keys(datas)
      return {
        backup: meta,
        section: 'summary',
        summary: {
          hasUserCfgs: Boolean(chavy_boxjs_userCfgs),
          sessionsCount: Array.isArray(chavy_boxjs_sessions)
            ? chavy_boxjs_sessions.length
            : 0,
          curSessionsCount:
            chavy_boxjs_cur_sessions && typeof chavy_boxjs_cur_sessions === 'object'
              ? Object.keys(chavy_boxjs_cur_sessions).length
              : 0,
          appSubCachesCount:
            chavy_boxjs_app_subCaches && typeof chavy_boxjs_app_subCaches === 'object'
              ? Object.keys(chavy_boxjs_app_subCaches).length
              : 0,
          dataKeysCount: dataKeys.length,
          dataKeys
        }
      }
    },

    boxjs_save_backup(args) {
      const backups = getGlobalBaks()
      const boxdata = getBoxData()
      const syscfgs = boxdata.syscfgs
      const backup = {
        id: args.id || uuidv4(),
        name: args.name || `全局备份 ${backups.length + 1}`,
        env: syscfgs.env,
        version: syscfgs.version,
        versionType: syscfgs.versionType,
        createTime: new Date(),
        tags: [syscfgs.env, syscfgs.version, syscfgs.versionType]
      }
      const backupData = {}
      backupData['chavy_boxjs_userCfgs'] = boxdata.usercfgs
      backupData['chavy_boxjs_sessions'] = boxdata.sessions
      backupData['chavy_boxjs_cur_sessions'] = boxdata.curSessions
      backupData['chavy_boxjs_app_subCaches'] = boxdata.appSubCaches
      Object.assign(backupData, boxdata.datas)
      backups.push(backup)
      $.setjson(backups, $.KEY_backups)
      $.setjson(backupData, backup.id)
      return backup
    },

    boxjs_update_backup(args) {
      if (!args.backupId) throw new Error('缺少必填参数 backupId')
      if (typeof args.name !== 'string' || !args.name) {
        throw new Error('缺少必填参数 name')
      }
      const backups = getGlobalBaks()
      const backup = backups.find((b) => b && b.id === args.backupId)
      if (!backup) throw new Error(`未找到全局备份: ${args.backupId}`)
      backup.name = args.name
      $.setjson(backups, $.KEY_backups)
      return backup
    },

    boxjs_delete_backup(args) {
      if (!args.backupId) throw new Error('缺少必填参数 backupId')
      const backups = getGlobalBaks()
      const idx = backups.findIndex((b) => b && b.id === args.backupId)
      if (idx === -1) throw new Error(`未找到全局备份: ${args.backupId}`)
      backups.splice(idx, 1)
      $.setdata('', args.backupId)
      $.setjson(backups, $.KEY_backups)
      return {
        deletedBackupId: args.backupId,
        remainingCount: backups.length
      }
    },

    boxjs_revert_backup(args) {
      if (!args.backupId) throw new Error('缺少必填参数 backupId')
      const backup = $.getjson(args.backupId, null)
      if (!backup || typeof backup !== 'object') {
        throw new Error(`未找到全局备份数据: ${args.backupId}`)
      }
      const {
        chavy_boxjs_sysCfgs,
        chavy_boxjs_sysApps,
        chavy_boxjs_sessions,
        chavy_boxjs_userCfgs,
        chavy_boxjs_cur_sessions,
        chavy_boxjs_app_subCaches,
        ...datas
      } = backup
      if (chavy_boxjs_sessions !== undefined) {
        $.setdata(JSON.stringify(chavy_boxjs_sessions), $.KEY_sessions)
      }
      if (chavy_boxjs_userCfgs !== undefined) {
        $.setdata(JSON.stringify(chavy_boxjs_userCfgs), $.KEY_usercfgs)
      }
      if (chavy_boxjs_cur_sessions !== undefined) {
        $.setdata(JSON.stringify(chavy_boxjs_cur_sessions), $.KEY_cursessions)
      }
      if (chavy_boxjs_app_subCaches !== undefined) {
        $.setdata(
          JSON.stringify(chavy_boxjs_app_subCaches),
          $.KEY_app_subCaches
        )
      }
      const isNull = (val) =>
        [undefined, null, 'null', 'undefined', ''].includes(val)
      const dataKeys = Object.keys(datas)
      dataKeys.forEach((datkey) =>
        $.setdata(isNull(datas[datkey]) ? '' : `${datas[datkey]}`, datkey)
      )
      return {
        revertedBackupId: args.backupId,
        restoredKeyCount: dataKeys.length
      }
    },

    boxjs_import_backup(args) {
      if (args.backup === undefined || args.backup === null) {
        throw new Error('缺少必填参数 backup')
      }
      const backupData =
        typeof args.backup === 'string' ? $.toObj(args.backup) : args.backup
      if (
        !backupData ||
        typeof backupData !== 'object' ||
        Array.isArray(backupData)
      ) {
        throw new Error('backup 必须是合法的 JSON 对象')
      }
      const backups = getGlobalBaks()
      const syscfgs = getSystemCfgs()
      const backup = {
        id: args.id || uuidv4(),
        name: args.name || `全局备份 ${backups.length + 1}`,
        env: syscfgs.env,
        version: syscfgs.version,
        versionType: syscfgs.versionType,
        createTime: new Date(),
        tags: [syscfgs.env, syscfgs.version, syscfgs.versionType]
      }
      backups.push(backup)
      $.setjson(backups, $.KEY_backups)
      $.setjson(backupData, backup.id)
      return backup
    },

    async boxjs_run_script(args) {
      if (!args.script && !args.url) {
        throw new Error('请提供 script（内联源码）或 url（远程脚本地址）')
      }
      return await runScriptCore({
        script: args.script,
        url: args.url,
        isRemote: !args.script && Boolean(args.url),
        argument: args.argument,
        timeout: args.timeout,
        mode: args.mode || 'auto'
      })
    },

    async boxjs_surge_api(args) {
      if (!args.path) throw new Error('缺少必填参数 path')
      return await surgeApiCore({
        method: args.method || 'GET',
        path: args.path,
        body: args.body
      })
    }
  }
}

function readMcpResource(uri) {
  const handlers = getMcpToolHandlers()
  if (uri === 'boxjs://info') return handlers.boxjs_get_info({})
  if (uri === 'boxjs://apps') return handlers.boxjs_list_apps({})
  if (uri === 'boxjs://usercfgs') return handlers.boxjs_get_user_cfgs({})
  if (uri === 'boxjs://sessions') return handlers.boxjs_list_sessions({})
  if (uri === 'boxjs://backups') return handlers.boxjs_list_backups({})

  const appMatch = /^boxjs:\/\/app\/(.+)$/.exec(uri)
  if (appMatch) {
    return handlers.boxjs_get_app({ appId: decodeURIComponent(appMatch[1]) })
  }
  const dataMatch = /^boxjs:\/\/data\/(.+)$/.exec(uri)
  if (dataMatch) {
    return handlers.boxjs_get_data({ key: decodeURIComponent(dataMatch[1]) })
  }
  const backupMatch = /^boxjs:\/\/backup\/(.+)$/.exec(uri)
  if (backupMatch) {
    return handlers.boxjs_get_backup({
      backupId: decodeURIComponent(backupMatch[1])
    })
  }
  throw new Error(`未知的资源 URI: ${uri}`)
}

async function dispatchMcpMessage(msg) {
  if (
    !msg ||
    typeof msg !== 'object' ||
    Array.isArray(msg) ||
    msg.jsonrpc !== '2.0' ||
    typeof msg.method !== 'string'
  ) {
    return mcpJsonRpcError(
      msg && typeof msg === 'object' ? msg.id : null,
      -32600,
      'Invalid Request'
    )
  }

  const isNotification =
    !Object.prototype.hasOwnProperty.call(msg, 'id') || msg.id === undefined
  const params = msg.params || {}

  if (isNotification) {
    // 通知类消息（如 notifications/initialized、notifications/cancelled）无需响应体
    return null
  }

  switch (msg.method) {
    case 'initialize': {
      const supportedVersions = [
        '2025-11-25',
        '2025-06-18',
        '2025-03-26',
        '2024-11-05'
      ]
      const reqVer = params.protocolVersion
      const protocolVersion = supportedVersions.includes(reqVer)
        ? reqVer
        : '2025-03-26'
      return mcpJsonRpcResult(msg.id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false }
        },
        serverInfo: {
          name: 'boxjs',
          version: $.version
        },
        instructions:
          'BoxJs MCP Server running inside the proxy rewrite script. Manage BoxJs persistent key-value data, apps, subscriptions, sessions, global backups, user preferences, Surge HTTP-API, and run scripts directly in the proxy runtime.'
      })
    }

    case 'ping':
      return mcpJsonRpcResult(msg.id, {})

    case 'tools/list':
      return mcpJsonRpcResult(msg.id, { tools: getMcpTools() })

    case 'tools/call': {
      const toolName = params.name
      const toolArgs = params.arguments || {}
      const handlers = getMcpToolHandlers()
      if (
        typeof toolName !== 'string' ||
        !Object.prototype.hasOwnProperty.call(handlers, toolName)
      ) {
        return mcpJsonRpcError(msg.id, -32602, `Unknown tool: ${toolName}`)
      }
      try {
        const result = await handlers[toolName](toolArgs)
        const text =
          typeof result === 'string'
            ? result
            : JSON.stringify(result === undefined ? null : result, null, 2)
        return mcpJsonRpcResult(msg.id, {
          content: [{ type: 'text', text }],
          isError: false
        })
      } catch (e) {
        const errMsg = e && e.message ? e.message : String(e)
        return mcpJsonRpcResult(msg.id, {
          content: [{ type: 'text', text: errMsg }],
          isError: true
        })
      }
    }

    case 'resources/list':
      return mcpJsonRpcResult(msg.id, { resources: getMcpResources() })

    case 'resources/templates/list':
      return mcpJsonRpcResult(msg.id, {
        resourceTemplates: getMcpResourceTemplates()
      })

    case 'resources/read': {
      const uri = params.uri
      if (typeof uri !== 'string' || !uri) {
        return mcpJsonRpcError(msg.id, -32602, 'Invalid params: missing uri')
      }
      try {
        const data = readMcpResource(uri)
        return mcpJsonRpcResult(msg.id, {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(data, null, 2)
            }
          ]
        })
      } catch (e) {
        return mcpJsonRpcError(
          msg.id,
          -32002,
          e && e.message ? e.message : String(e)
        )
      }
    }

    case 'prompts/list':
      return mcpJsonRpcResult(msg.id, { prompts: [] })

    default:
      return mcpJsonRpcError(
        msg.id,
        -32601,
        `Method not found: ${msg.method}`
      )
  }
}

async function handleMcp() {
  $.mcpStatus = 200
  $.mcpHeaders = {}
  $.mcpBody = ''

  try {
    if (!$.isPost) {
      $.mcpStatus = 405
      $.mcpHeaders = { Allow: 'POST, OPTIONS' }
      $.mcpBody = $.toStr(
        mcpJsonRpcError(
          null,
          -32000,
          'Method Not Allowed: stateless MCP server only accepts POST'
        )
      )
      return
    }

    let payload = null
    if (typeof $request.body === 'string') {
      try {
        payload = JSON.parse($request.body)
      } catch {
        $.mcpBody = $.toStr(mcpJsonRpcError(null, -32700, 'Parse error'))
        return
      }
    } else if ($request.body && typeof $request.body === 'object') {
      payload = $request.body
    } else {
      $.mcpBody = $.toStr(mcpJsonRpcError(null, -32700, 'Parse error'))
      return
    }

    if (Array.isArray(payload)) {
      if (payload.length === 0) {
        $.mcpBody = $.toStr(mcpJsonRpcError(null, -32600, 'Invalid Request'))
        return
      }
      const responses = []
      for (const item of payload) {
        const resp = await dispatchMcpMessage(item)
        if (resp !== null) responses.push(resp)
      }
      if (responses.length === 0) {
        $.mcpStatus = 202
        $.mcpBody = ''
      } else {
        $.mcpBody = $.toStr(responses)
      }
      return
    }

    const resp = await dispatchMcpMessage(payload)
    if (resp === null) {
      $.mcpStatus = 202
      $.mcpBody = ''
    } else {
      $.mcpBody = $.toStr(resp)
    }
  } catch (e) {
    $.logErr(e)
    $.mcpStatus = 200
    $.mcpBody = $.toStr(
      mcpJsonRpcError(null, -32603, e && e.message ? e.message : String(e))
    )
  }
}

/**
 * ===================================
 * 结束类函数
 * ===================================
 */
function doneBox() {
  // 记录当前使用哪个域名访问
  $.setdata(getHost($request.url), $.KEY_boxjs_host)
  if ($.isOptions) doneOptions()
  else if ($.isMcp) doneMcp()
  else if ($.isPage) donePage()
  else if ($.isQuery) doneQuery()
  else if ($.isApi) doneApi()
  else $.done()
}

function getBaseDoneHeaders(mixHeaders = {}) {
  return Object.assign(
    {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST,GET,OPTIONS,PUT,DELETE',
      'Access-Control-Allow-Headers':
        'Origin, X-Requested-With, Content-Type, Accept, Authorization, Mcp-Session-Id, MCP-Protocol-Version',
      'Access-Control-Expose-Headers': 'Mcp-Session-Id, MCP-Protocol-Version'
    },
    mixHeaders
  )
}

function getHtmlDoneHeaders() {
  return getBaseDoneHeaders({
    'Content-Type': 'text/html;charset=UTF-8'
  })
}
function getJsonDoneHeaders() {
  return getBaseDoneHeaders({
    'Content-Type': 'application/json; charset=utf-8'
  })
}

function doneOptions() {
  const headers = getBaseDoneHeaders()
  if ($.isQuanX()) $.done({ headers })
  else $.done({ response: { headers } })
}

function doneMcp() {
  const status = $.mcpStatus || 200
  const statusTextMap = {
    200: 'OK',
    202: 'Accepted',
    400: 'Bad Request',
    405: 'Method Not Allowed'
  }
  const headers = getBaseDoneHeaders(
    Object.assign(
      status === 202
        ? {}
        : { 'Content-Type': 'application/json; charset=utf-8' },
      $.mcpHeaders || {}
    )
  )
  const body = $.mcpBody === undefined || $.mcpBody === null ? '' : $.mcpBody
  if ($.isQuanX()) {
    const statusText = statusTextMap[status] || 'OK'
    $.done({ status: `HTTP/1.1 ${status} ${statusText}`, headers, body })
  } else {
    $.done({ response: { status, headers, body } })
  }
}

function donePage() {
  const headers = getHtmlDoneHeaders()
  if ($.isQuanX()) $.done({ status: 'HTTP/1.1 200', headers, body: $.html })
  else $.done({ response: { status: 200, headers, body: $.html } })
}

function doneQuery() {
  $.json = $.toStr($.json)
  const headers = getJsonDoneHeaders()
  if ($.isQuanX()) $.done({ status: 'HTTP/1.1 200', headers, body: $.json })
  else $.done({ response: { status: 200, headers, body: $.json } })
}

function doneApi() {
  $.json = $.toStr($.json)
  const headers = getJsonDoneHeaders()
  if ($.isQuanX()) $.done({ status: 'HTTP/1.1 200', headers, body: $.json })
  else $.done({ response: { status: 200, headers, body: $.json } })
}

/**
 * EnvJs
 */
//prettier-ignore
function Env(e,t){class s{constructor(e){this.env=e}send(e,t="GET"){e="string"==typeof e?{url:e}:e;let s=this.get;"POST"===t&&(s=this.post);const i=new Promise((t,i)=>{s.call(this,e,(e,s,o)=>{e?i(e):t(s)})});return e.timeout?((e,t=1e3)=>Promise.race([e,new Promise((e,s)=>{setTimeout(()=>{s(new Error("请求超时"))},t)})]))(i,e.timeout):i}get(e){return this.send.call(this.env,e)}post(e){return this.send.call(this.env,e,"POST")}}return new class{constructor(e,t){this.logLevels={debug:0,info:1,warn:2,error:3},this.logLevelPrefixs={debug:"[DEBUG] ",info:"[INFO] ",warn:"[WARN] ",error:"[ERROR] "},this.logLevel="info",this.name=e,this.http=new s(this),this.data=null,this.dataFile="box.dat",this.logs=[],this.isMute=!1,this.isNeedRewrite=!1,this.logSeparator="\n",this.encoding="utf-8",this.startTime=(new Date).getTime(),Object.assign(this,t),this.log("",`🔔${this.name}, 开始!`)}getEnv(){return"undefined"!=typeof Egern?"Egern":"undefined"!=typeof $environment&&$environment["surge-version"]?"Surge":"undefined"!=typeof $environment&&$environment["stash-version"]?"Stash":"undefined"!=typeof module&&module.exports?"Node.js":"undefined"!=typeof $task?"Quantumult X":"undefined"!=typeof $loon?"Loon":"undefined"!=typeof $rocket?"Shadowrocket":void 0}isNode(){return"Node.js"===this.getEnv()}isQuanX(){return"Quantumult X"===this.getEnv()}isSurge(){return"Surge"===this.getEnv()}isLoon(){return"Loon"===this.getEnv()}isShadowrocket(){return"Shadowrocket"===this.getEnv()}isStash(){return"Stash"===this.getEnv()}isEgern(){return"Egern"===this.getEnv()}toObj(e,t=null){try{return JSON.parse(e)}catch{return t}}toStr(e,t=null,...s){try{return JSON.stringify(e,...s)}catch{return t}}getjson(e,t){let s=t;if(this.getdata(e))try{s=JSON.parse(this.getdata(e))}catch{}return s}setjson(e,t){try{return this.setdata(JSON.stringify(e),t)}catch{return!1}}getScript(e){return new Promise(t=>{this.get({url:e},(e,s,i)=>t(i))})}runScript(e,t){return new Promise(s=>{let i=this.getdata("@chavy_boxjs_userCfgs.httpapi");i=i?i.replace(/\n/g,"").trim():i;let o=this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout");o=o?1*o:20,o=t&&t.timeout?t.timeout:o;const[r,a]=i.split("@"),n={url:`http://${a}/v1/scripting/evaluate`,body:{script_text:e,mock_type:"cron",timeout:o},headers:{"X-Key":r,Accept:"*/*"},policy:"DIRECT",timeout:o};this.post(n,(e,t,i)=>s(i))}).catch(e=>this.logErr(e))}loaddata(){if(!this.isNode())return{};{this.fs=this.fs?this.fs:require("fs"),this.path=this.path?this.path:require("path");const e=this.path.resolve(this.dataFile),t=this.path.resolve(process.cwd(),this.dataFile),s=this.fs.existsSync(e),i=!s&&this.fs.existsSync(t);if(!s&&!i)return{};{const i=s?e:t;try{return JSON.parse(this.fs.readFileSync(i))}catch(e){return{}}}}}writedata(){if(this.isNode()){this.fs=this.fs?this.fs:require("fs"),this.path=this.path?this.path:require("path");const e=this.path.resolve(this.dataFile),t=this.path.resolve(process.cwd(),this.dataFile),s=this.fs.existsSync(e),i=!s&&this.fs.existsSync(t),o=JSON.stringify(this.data);s?this.fs.writeFileSync(e,o):i?this.fs.writeFileSync(t,o):this.fs.writeFileSync(e,o)}}lodash_get(e,t,s=void 0){const i=t.replace(/\[(\d+)\]/g,".$1").split(".");let o=e;for(const e of i)if(o=Object(o)[e],void 0===o)return s;return o}lodash_set(e,t,s){return Object(e)!==e||(Array.isArray(t)||(t=t.toString().match(/[^.[\]]+/g)||[]),t.slice(0,-1).reduce((e,s,i)=>Object(e[s])===e[s]?e[s]:e[s]=(Math.abs(t[i+1])|0)===+t[i+1]?[]:{},e)[t[t.length-1]]=s),e}getdata(e){let t=this.getval(e);if(/^@/.test(e)){const[,s,i]=/^@(.*?)\.(.*?)$/.exec(e),o=s?this.getval(s):"";if(o)try{const e=JSON.parse(o);t=e?this.lodash_get(e,i,""):t}catch(e){t=""}}return t}setdata(e,t){let s=!1;if(/^@/.test(t)){const[,i,o]=/^@(.*?)\.(.*?)$/.exec(t),r=this.getval(i),a=i?"null"===r?null:r||"{}":"{}";try{const t=JSON.parse(a);this.lodash_set(t,o,e),s=this.setval(JSON.stringify(t),i)}catch(t){const r={};this.lodash_set(r,o,e),s=this.setval(JSON.stringify(r),i)}}else s=this.setval(e,t);return s}getval(e){switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Egern":return $persistentStore.read(e);case"Quantumult X":return $prefs.valueForKey(e);case"Node.js":return this.data=this.loaddata(),this.data[e];default:return this.data&&this.data[e]||null}}setval(e,t){switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Egern":return $persistentStore.write(e,t);case"Quantumult X":return $prefs.setValueForKey(e,t);case"Node.js":return this.data=this.loaddata(),this.data[t]=e,this.writedata(),!0;default:return this.data&&this.data[t]||null}}initGotEnv(e){this.got=this.got?this.got:require("got"),this.cktough=this.cktough?this.cktough:require("tough-cookie"),this.ckjar=this.ckjar?this.ckjar:new this.cktough.CookieJar,e&&(e.headers=e.headers?e.headers:{},e&&(e.headers=e.headers?e.headers:{},void 0===e.headers.cookie&&void 0===e.headers.Cookie&&void 0===e.cookieJar&&(e.cookieJar=this.ckjar)))}get(e,t=()=>{}){switch(e.headers&&(delete e.headers["Content-Type"],delete e.headers["Content-Length"],delete e.headers["content-type"],delete e.headers["content-length"]),e.params&&(e.url+="?"+this.queryStr(e.params)),void 0===e.followRedirect||e.followRedirect||((this.isSurge()||this.isLoon())&&(e["auto-redirect"]=!1),this.isQuanX()&&(e.opts?e.opts.redirection=!1:e.opts={redirection:!1})),this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Egern":default:this.isSurge()&&this.isNeedRewrite&&(e.headers=e.headers||{},Object.assign(e.headers,{"X-Surge-Skip-Scripting":!1})),$httpClient.get(e,(e,s,i)=>{!e&&s&&(s.body=i,s.statusCode=s.status?s.status:s.statusCode,s.status=s.statusCode),t(e,s,i)});break;case"Quantumult X":this.isNeedRewrite&&(e.opts=e.opts||{},Object.assign(e.opts,{hints:!1})),$task.fetch(e).then(e=>{const{statusCode:s,statusCode:i,headers:o,body:r,bodyBytes:a}=e;t(null,{status:s,statusCode:i,headers:o,body:r,bodyBytes:a},r,a)},e=>t(e&&e.error||"UndefinedError"));break;case"Node.js":let s=require("iconv-lite");this.initGotEnv(e),this.got(e).on("redirect",(e,t)=>{try{if(e.headers["set-cookie"]){const s=e.headers["set-cookie"].map(this.cktough.Cookie.parse).toString();s&&this.ckjar.setCookieSync(s,null),t.cookieJar=this.ckjar}}catch(e){this.logErr(e)}}).then(e=>{const{statusCode:i,statusCode:o,headers:r,rawBody:a}=e,n=s.decode(a,this.encoding);t(null,{status:i,statusCode:o,headers:r,rawBody:a,body:n},n)},e=>{const{message:i,response:o}=e;t(i,o,o&&s.decode(o.rawBody,this.encoding))})}}post(e,t=()=>{}){const s=e.method?e.method.toLocaleLowerCase():"post";switch(e.body&&e.headers&&!e.headers["Content-Type"]&&!e.headers["content-type"]&&(e.headers["content-type"]="application/x-www-form-urlencoded"),e.headers&&(delete e.headers["Content-Length"],delete e.headers["content-length"]),void 0===e.followRedirect||e.followRedirect||((this.isSurge()||this.isLoon())&&(e["auto-redirect"]=!1),this.isQuanX()&&(e.opts?e.opts.redirection=!1:e.opts={redirection:!1})),this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Egern":default:this.isSurge()&&this.isNeedRewrite&&(e.headers=e.headers||{},Object.assign(e.headers,{"X-Surge-Skip-Scripting":!1})),$httpClient[s](e,(e,s,i)=>{!e&&s&&(s.body=i,s.statusCode=s.status?s.status:s.statusCode,s.status=s.statusCode),t(e,s,i)});break;case"Quantumult X":e.method=s,this.isNeedRewrite&&(e.opts=e.opts||{},Object.assign(e.opts,{hints:!1})),$task.fetch(e).then(e=>{const{statusCode:s,statusCode:i,headers:o,body:r,bodyBytes:a}=e;t(null,{status:s,statusCode:i,headers:o,body:r,bodyBytes:a},r,a)},e=>t(e&&e.error||"UndefinedError"));break;case"Node.js":let i=require("iconv-lite");this.initGotEnv(e);const{url:o,...r}=e;this.got[s](o,r).then(e=>{const{statusCode:s,statusCode:o,headers:r,rawBody:a}=e,n=i.decode(a,this.encoding);t(null,{status:s,statusCode:o,headers:r,rawBody:a,body:n},n)},e=>{const{message:s,response:o}=e;t(s,o,o&&i.decode(o.rawBody,this.encoding))})}}time(e,t=null){const s=t?new Date(t):new Date;let i={"M+":s.getMonth()+1,"d+":s.getDate(),"H+":s.getHours(),"m+":s.getMinutes(),"s+":s.getSeconds(),"q+":Math.floor((s.getMonth()+3)/3),S:s.getMilliseconds()};/(y+)/.test(e)&&(e=e.replace(RegExp.$1,(s.getFullYear()+"").substr(4-RegExp.$1.length)));for(let t in i)new RegExp("("+t+")").test(e)&&(e=e.replace(RegExp.$1,1==RegExp.$1.length?i[t]:("00"+i[t]).substr((""+i[t]).length)));return e}queryStr(e){let t="";for(const s in e){let i=e[s];null!=i&&""!==i&&("object"==typeof i&&(i=JSON.stringify(i)),t+=`${s}=${i}&`)}return t=t.substring(0,t.length-1),t}msg(t=e,s="",i="",o={}){const r=e=>{const{$open:t,$copy:s,$media:i,$mediaMime:o}=e;switch(typeof e){case void 0:return e;case"string":switch(this.getEnv()){case"Surge":case"Stash":case"Egern":default:return{url:e};case"Loon":case"Shadowrocket":return e;case"Quantumult X":return{"open-url":e};case"Node.js":return}case"object":switch(this.getEnv()){case"Surge":case"Stash":case"Shadowrocket":case"Egern":default:{const r={};let a=e.openUrl||e.url||e["open-url"]||t;a&&Object.assign(r,{action:"open-url",url:a});let n=e["update-pasteboard"]||e.updatePasteboard||s;n&&Object.assign(r,{action:"clipboard",text:n});let h=e.mediaUrl||e["media-url"]||i;if(h){let e,t;if(h.startsWith("http"));else if(h.startsWith("data:")){const[s]=h.split(";"),[,i]=h.split(",");e=i,t=s.replace("data:","")}else{e=h,t=(e=>{const t={JVBERi0:"application/pdf",R0lGODdh:"image/gif",R0lGODlh:"image/gif",iVBORw0KGgo:"image/png","/9j/":"image/jpg"};for(var s in t)if(0===e.indexOf(s))return t[s];return null})(h)}Object.assign(r,{"media-url":h,"media-base64":e,"media-base64-mime":o??t})}return Object.assign(r,{"auto-dismiss":e["auto-dismiss"],sound:e.sound}),r}case"Loon":{const s={};let o=e.openUrl||e.url||e["open-url"]||t;o&&Object.assign(s,{openUrl:o});let r=e.mediaUrl||e["media-url"]||i;return r&&Object.assign(s,{mediaUrl:r}),console.log(JSON.stringify(s)),s}case"Quantumult X":{const o={};let r=e["open-url"]||e.url||e.openUrl||t;r&&Object.assign(o,{"open-url":r});let a=e.mediaUrl||e["media-url"]||i;a&&Object.assign(o,{"media-url":a});let n=e["update-pasteboard"]||e.updatePasteboard||s;return n&&Object.assign(o,{"update-pasteboard":n}),console.log(JSON.stringify(o)),o}case"Node.js":return}default:return}};if(!this.isMute)switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Egern":default:$notification.post(t,s,i,r(o));break;case"Quantumult X":$notify(t,s,i,r(o));case"Node.js":}if(!this.isMuteLog){let e=["","==============📣系统通知📣=============="];e.push(t),s&&e.push(s),i&&e.push(i),console.log(e.join("\n")),this.logs=this.logs.concat(e)}}debug(...e){this.logLevels[this.logLevel]<=this.logLevels.debug&&(e.length>0&&(this.logs=[...this.logs,...e]),console.log(`${this.logLevelPrefixs.debug}${e.map(e=>e??String(e)).join(this.logSeparator)}`))}info(...e){this.logLevels[this.logLevel]<=this.logLevels.info&&(e.length>0&&(this.logs=[...this.logs,...e]),console.log(`${this.logLevelPrefixs.info}${e.map(e=>e??String(e)).join(this.logSeparator)}`))}warn(...e){this.logLevels[this.logLevel]<=this.logLevels.warn&&(e.length>0&&(this.logs=[...this.logs,...e]),console.log(`${this.logLevelPrefixs.warn}${e.map(e=>e??String(e)).join(this.logSeparator)}`))}error(...e){this.logLevels[this.logLevel]<=this.logLevels.error&&(e.length>0&&(this.logs=[...this.logs,...e]),console.log(`${this.logLevelPrefixs.error}${e.map(e=>e??String(e)).join(this.logSeparator)}`))}log(...e){e.length>0&&(this.logs=[...this.logs,...e]),console.log(e.map(e=>e??String(e)).join(this.logSeparator))}logErr(e,t){switch(this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Egern":case"Quantumult X":default:this.log("",`❗️${this.name}, 错误!`,t,e);break;case"Node.js":this.log("",`❗️${this.name}, 错误!`,t,void 0!==e.message?e.message:e,e.stack)}}wait(e){return new Promise(t=>setTimeout(t,e))}done(e={}){const t=((new Date).getTime()-this.startTime)/1e3;switch(this.log("",`🔔${this.name}, 结束! 🕛 ${t} 秒`),this.log(),this.getEnv()){case"Surge":case"Loon":case"Stash":case"Shadowrocket":case"Egern":case"Quantumult X":default:$done(e);break;case"Node.js":process.exit(1)}}}(e,t)}
