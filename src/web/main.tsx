import './styles.css';
import { fallbackToRu, loadDict } from './i18n';

// после нового деплоя старые чанки пропадают: перезагружаем страницу один раз
window.addEventListener('vite:preloadError', (e) => {
  // без сети перезагрузка увела бы на страницу браузера «Нет интернета» — пусть ошибку покажет Boundary
  if (!navigator.onLine || sessionStorage.getItem('chunk-reload')) return;
  e.preventDefault();
  sessionStorage.setItem('chunk-reload', '1');
  location.reload();
});
setTimeout(() => sessionStorage.removeItem('chunk-reload'), 10_000);


// сначала словарь языка (для ru — ничего), потом всё приложение; не загрузился — работаем по-русски
loadDict()
  .catch(fallbackToRu)
  .finally(() => import('./root'));
