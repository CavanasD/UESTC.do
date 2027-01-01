const form = document.querySelector('form'),
  stopButton = document.querySelector('#stop'),
  statusLine = document.querySelector('p')
async function render() {
  const { grant, last } = await chrome.storage.local.get(['grant', 'last'])
  form.hidden = !!grant
  stopButton.hidden = !grant
  document.querySelector('span').textContent = grant ? '已连接' : '课程同步'
  statusLine.textContent = grant
    ? last
      ? last.site +
        ' · ' +
        last.count +
        ' 项 · ' +
        new Date(last.at).toLocaleString('zh-CN', {
          month: 'numeric',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      : '打开作业或考试列表即可同步'
    : '在「设置 → 浏览器」获取配对码'
}
form.onsubmit = async (e) => {
  e.preventDefault()
  const button = form.querySelector('button')
  if (button.disabled) return
  button.disabled = true
  try {
    const result = await chrome.runtime.sendMessage({
      type: 'pair',
      code: form.querySelector('input').value,
    })
    if (result.ok) {
      form.reset()
      await render()
    } else statusLine.textContent = result.error
  } catch {
    statusLine.textContent = '请重新打开扩展'
  } finally {
    button.disabled = false
  }
}
stopButton.onclick = async () => {
  await chrome.runtime.sendMessage({ type: 'stop' })
  await render()
}
void render()
