export const failure = (statusCode, message) => Object.assign(new Error(message), {statusCode})
export const input = (value, max = 8000) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw failure(400, '请输入有效内容')
  return value.trim()
}
