// The canvas is a layout target. The application must also work after the editor resizes it.
export function previewTarget(value) {
  if (!value || ![value.width,value.height].every(n => Number.isInteger(n) && n >= 160 && n <= 8192)) return null
  return {width:value.width,height:value.height,
    input:value.input === 'touch' ? 'touch' : value.input === 'pointer' ? 'pointer' : undefined,
    from:value.from === 'compact' ? 'compact' : value.from === 'wide' ? 'wide' : undefined}
}

export function designBrief(viewport) {
  const target = previewTarget(viewport)
  return [
    target ? `本次编辑器的目标预览窗口约为 ${target.width} × ${target.height} CSS px。` : '默认编辑器预览约为 920 × 640 CSS px。',
    target?.input === 'touch' || target?.from === 'compact' ? '任务发起于触控设备或紧凑布局。先安排单手能触达的主操作、足够大的触控目标、竖屏与横屏控制，再展开桌面布局。' : '桌面发起的任务也要保留触控与小屏操作。',
    '产物运行在可调整宽高的 iframe 内，也可独立打开。使用当前文档视口做布局。保留 viewport meta。将用户明确指定的审美、语言和功能放在首位。',
    '从应用的主要动作设计首屏。选择与题材相关的色调、字型层级与一个可辨认的视觉细节。让标题、真实数据、主体内容、主要操作有明确主次。用有意义的初始内容与空状态。避免给每段文字加卡片或标签、重复说明、装饰性仪表盘。每个可见控件应有实际行为。',
    '沿用一套间距、字号和控件高度。正文可读，数字对齐，交互具备聚焦、悬停、按下、禁用状态。使用本地 CSS、系统字体和自绘图形；在离线构建与受限网络下保留视觉完整性。修改现有项目时保留其内容和已确认的视觉风格。',
    '检查 390×778、514×714、334×336、258×970、920×640、1440×900 下的排布。主容器允许收缩，长文本换行；在低高度或窄宽度重排控件。长内容自然纵向滚动，不用全页缩放或 overflow:hidden 掩盖溢出。',
    '游戏、画布、地图优先分配给可操作区域。游戏棋盘保持比例，用可用宽度与剩余高度中较小者决定边长；标题与 HUD 紧凑，开始/暂停和方向控制在同一游戏画面内可达。小屏合并信息区，为高度约 336px 的矮窗单设 compact HUD，减少次要文字、留白和面板，不把棋盘及开始/暂停推到屏幕外；极窄时方向键可用单行四键或紧凑十字布局。列表、表单和内容网站则保留自然阅读流，不强制塞进一屏。',
    '新建单屏棋盘游戏时读取并 import 脚手架 src/game-layout.css。把 data-game-hud、data-game-stage、data-game-controls 放在 data-game-shell 的三个直接子节点，把正方形 data-game-board 放在 stage 中，次要文案可用 data-game-secondary。保留该几何骨架，用自己的艺术设计填充各区域。若迭代旧项目缺少此文件，沿用现有结构并按相同宽高约束调整。棋盘上的开始/暂停与方向控件需要明确可点。',
    '界面要像针对这个用途设计的成品。游戏先选一种具体的美术方向，例如掌机像素风、纸上棋盘或街机屏幕，再让棋盘边界、角色、食物、按钮和计分板有同一套造型语言；蛇头要有朝向，食物要能辨认。门户、编辑工具和数据应用各按自己的使用场景设计。避免默认的深蓝背景加几张圆角数据卡和通用圆点素材。将画面篇幅让给主要内容，用清晰的视觉焦点代替与功能无关的文案。',
    '在写入文件前简短说明用户即将看到的变化。交付用一小段说明完成了什么、在哪里操作。只有实际执行过的检查才称为已验证。'
  ].join('\n')
}
