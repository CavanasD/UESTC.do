const name = new URL(location).searchParams.get('name')
document.querySelector('b').textContent = name
campusPortal.host((host) => (document.querySelector('span').textContent = host))
campusPortal.status((s) => (document.querySelector('p').textContent = s))
for (const btn of document.querySelectorAll('button'))
  btn.onclick = async () => {
    const p = document.querySelector('p')
    btn.disabled = true
    try {
      p.textContent = await campusPortal.go(btn.dataset.mode)
    } catch (e) {
      p.textContent = e.message.split('Error: ').at(-1)
    } finally {
      btn.disabled = false
    }
  }
