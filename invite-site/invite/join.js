const id = location.hash.slice(1).toUpperCase();
if (/^[0-9A-F]{24}$/.test(id)) {
  const code = id.match(/.{4}/g).join('-');
  document.getElementById('help').textContent = 'Open Tallo to request access, or paste this code in Settings → Family.';
  document.getElementById('code').textContent = code;
  document.getElementById('open').href = 'tallo-family://invite/' + id;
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
