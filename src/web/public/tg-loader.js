// Подключает telegram-web-app.js только внутри Telegram: в обычном браузере лишнего запроса к telegram.org нет.
// Скрипт классический и синхронный, поэтому выполняется раньше модуля main.tsx.
(function () {
  var inTg = /tgWebAppData=/.test(location.hash);
  try {
    inTg = inTg || !!sessionStorage.getItem('__telegram__initParams');
  } catch (e) {}
  if (inTg) document.write('<script src="https://telegram.org/js/telegram-web-app.js"><\/script>');
})();
