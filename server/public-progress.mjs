// Persist only public assistant text and file progress, bounded independently of token frequency.
export function publicProgress(emit) {
  let pending = ''
  let timer
  let remaining = 32_000
  let started = false
  let lastProgress = 0

  function flush() {
    clearTimeout(timer)
    timer = undefined
    if (pending) emit('reply_delta',pending)
    pending = ''
  }

  function receive(event) {
    if (event.type === 'message_start' || event.type === 'message_end') {
      flush()
      started = false
      lastProgress = 0
      return
    }
    if (event.type !== 'message_update') return
    const update = event.assistantMessageEvent
    if (update?.type === 'text_delta' && update.delta && remaining > 0) {
      if (!started) {
        emit('reply_start','')
        started = true
      }
      const text = update.delta.slice(0,remaining)
      pending += text
      remaining -= text.length
      if (pending.length >= 384) flush()
      else timer ??= setTimeout(flush,150)
    }
    if (update?.type === 'text_end') flush()
    if (update?.type === 'toolcall_start') lastProgress = 0
    if (update?.type !== 'toolcall_delta' || Date.now()-lastProgress < 800) return
    const call = update.partial?.content?.[update.contentIndex]
    if (call?.name !== 'write_file') return
    const {path,text} = call.arguments ?? {}
    if (typeof path !== 'string' || !/^(?:src\/[\w./-]+|index\.html|app\.json)$/.test(path) || typeof text !== 'string' || !text.length) return
    lastProgress = Date.now()
    flush()
    emit('writing',JSON.stringify({path:path.slice(0,180),characters:text.length}))
  }
  return {receive,flush}
}
