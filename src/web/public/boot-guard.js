// Страховка загрузки: если основной бандл или стили не пришли (деплой переключился между загрузкой HTML и скрипта,
// старая вкладка, обрыв связи), страница осталась бы пустой без единой кнопки. Перезагружаемся один раз за минуту.
// Обработчик vite:preloadError в main.tsx живёт в самом бандле и в этом случае не помог бы. Внешний файл — из-за CSP.
(function () {
  var KEY = 'boot-reload';
  function retry() {
    if (!navigator.onLine) return;
    try {
      var at = Number(sessionStorage.getItem(KEY) || 0);
      if (Date.now() - at < 60000) return;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch (e) {
      return; // без хранилища не можем защититься от цикла перезагрузок
    }
    location.reload();
  }
  window.addEventListener(
    'error',
    function (e) {
      var t = e.target;
      var url = t && (t.tagName === 'SCRIPT' ? t.src : t.tagName === 'LINK' && t.rel === 'stylesheet' ? t.href : '');
      // скрипт или стили новой сборки ещё не разошлись по сети Vercel: подождём чуть-чуть и перезагрузим
      if (url && /\/assets\//.test(url)) setTimeout(retry, 1500);
    },
    true,
  );
  window.addEventListener('load', function () {
    setTimeout(function () {
      var root = document.getElementById('root');
      if (root && !root.childElementCount) retry();
    }, 8000);
  });
})();
