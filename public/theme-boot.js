try {
  const theme = localStorage.getItem('jira-jr-theme');
  document.documentElement.dataset.theme = ['light', 'dark'].includes(theme) ? theme : 'system';
} catch {
  document.documentElement.dataset.theme = 'system';
}
