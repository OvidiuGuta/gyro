export function bootstrapPlayground(root: HTMLElement | null): void {
  if (!root) {
    return;
  }
  root.dataset.ready = 'true';
}

if (typeof document !== 'undefined') {
  bootstrapPlayground(document.getElementById('app'));
}
