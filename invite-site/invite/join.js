const id = location.hash.slice(1).toUpperCase();
if (/^[0-9A-F]{20}$/.test(id)) {
  const code = id.match(/.{4}/g).join('-');
  document.getElementById('help').textContent = 'Open the app to join, or paste this code in Groups → Join group.';
  document.getElementById('code').textContent = code;
  document.getElementById('open').href = 'tallo://invite/' + id;
  const copy = document.getElementById('copy');
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Select the code above to copy';
    }
  };
  document.getElementById('actions').hidden = false;
}
