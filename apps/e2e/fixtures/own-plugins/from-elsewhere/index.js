export default {
  activate(aldine) {
    aldine.ui.registerSidebarPanel({
      id: 'from-elsewhere',
      title: 'From elsewhere',
      render(el) {
        const load = document.createElement('button');
        load.textContent = 'Load';
        load.dataset.testid = 'from-elsewhere-load';
        const p = document.createElement('p');
        p.dataset.testid = 'from-elsewhere-result';
        el.append(load, p);
        load.onclick = async () => {
          const script = await import('https://plugins.example/widget.js').then((m) => m.default, () => 'no script');
          const data = await fetch('https://plugins.example/data').then((r) => r.text(), () => 'no data');
          p.textContent = `${script}, ${data}`;
        };
      },
    });
  },
};
