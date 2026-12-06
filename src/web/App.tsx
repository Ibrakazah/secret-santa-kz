import { Component, Suspense, lazy, useEffect, type ReactNode } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from './components/Header';
import { OfflineBar } from './components/OfflineBar';
import { Snow } from './components/Snow';
import { Scene } from './components/Scene';
import { ButtonSparkles } from './components/ButtonSparkles';
import { DrawShuffleHost } from './components/DrawShuffle';
import { Spinner } from './components/Ui';
import { Illu } from './components/Illustrations';
import { useMe } from './lib/hooks';
import { useTitle } from './lib/title';
import { AuthPage } from './pages/Auth';
import { HomePage } from './pages/Home';
import { JoinPage } from './pages/Join';
import { t } from './i18n';
import { useLangSync } from './i18n/LangSwitch';
import { screenKey } from './lib/tabs';
import { useFocusKeeper } from './lib/focusKeeper';
const CuratePage = lazy(() => import('./pages/Curate').then((m) => ({ default: m.CuratePage })));
const IdeasPage = lazy(() => import('./pages/Ideas').then((m) => ({ default: m.IdeasPage })));
const ProfilePage = lazy(() => import('./pages/Profile').then((m) => ({ default: m.ProfilePage })));
const GroupPage = lazy(() => import('./pages/Group').then((m) => ({ default: m.GroupPage })));
const PartyPage = lazy(() => import('./pages/Party').then((m) => ({ default: m.PartyPage })));
const NewGroupPage = lazy(() => import('./pages/NewGroup').then((m) => ({ default: m.NewGroupPage })));

export class Boundary extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() {
    return { err: true };
  }
  componentDidCatch(error: unknown) {
    console.error('[ui] render error', error);
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="card center-text shell-state">
        <Illu name="garland-broken" size={140} />
        <h2>{t('Что-то пошло не так')}</h2>
        <p className="muted">{t('Обновите страницу — все данные на месте.')}</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          {t('Обновить')}
        </button>
      </div>
    );
  }
}

/** При переходе на другой экран — наверх: иначе страница остаётся на прокрутке предыдущей. Заодно следит, чтобы фокус не терялся на body. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useFocusKeeper();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Shell() {
  const { pathname } = useLocation();
  return (
    <>
      <ScrollToTop />
      <a className="skip-link" href="#main">
        {t('К содержимому')}
      </a>
      <Scene />
      <Snow />
      <ButtonSparkles />
      <Header />
      <OfflineBar />
      <main className="page" id="main" tabIndex={-1}>
        {/* key: ошибка рендера на одном экране не должна «залипать» на всех остальных */}
        <Boundary key={screenKey(pathname)}>
          <Suspense fallback={<Spinner label={t('Загружаем…')} />}>
            <Outlet />
          </Suspense>
        </Boundary>
      </main>
      <DrawShuffleHost />
    </>
  );
}

function PartyShell() {
  const { pathname } = useLocation();
  const me = useMe().data;
  // язык демо-героя общий для всех — не подхватываем его с сервера
  useLangSync(!!me, me?.isDemo ? undefined : me?.lang);
  return (
    <>
      <ScrollToTop />
      <Scene />
      <Snow />
      <main className="party-main" id="main" tabIndex={-1}>
        <Boundary key={screenKey(pathname)}>
          <Suspense fallback={<Spinner label={t('Загружаем…')} />}>
            <Outlet />
          </Suspense>
        </Boundary>
      </main>
    </>
  );
}

function RequireAuth() {
  const { data, isPending, isError, refetch } = useMe();
  const loc = useLocation();
  if (isPending) return <Spinner label={t('Заходим…')} />;
  // Ошибка фонового опроса при уже известном пользователе не должна сносить открытый экран
  // (и всё, что в нём набрано): показываем карточку, только если данных нет вовсе.
  if (isError && data === undefined)
    return (
      <div className="card center-text shell-state">
        <Illu name="garland-broken" size={140} />
        <h2>{t('Не достучались до Северного полюса')}</h2>
        <p className="muted">{t('Проверьте интернет и попробуйте ещё раз.')}</p>
        <button className="btn btn-primary" onClick={() => refetch()}>
          {t('Повторить')}
        </button>
      </div>
    );
  if (!data) return <Navigate to={`/auth?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <Outlet />;
}

function NotFound() {
  useTitle(t('Страница не найдена'));
  return (
    <div className="card center-text shell-state">
      <Illu name="lost-reindeer" size={160} />
      <h2>{t('Тут никого нет')}</h2>
      <p className="muted">{t('Такой страницы не существует.')}</p>
      <Link className="btn btn-primary" to="/">
        {t('На главную')}
      </Link>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/j/:code" element={<JoinPage />} />
        <Route element={<RequireAuth />}>
          <Route index element={<HomePage />} />
          <Route path="/groups/new" element={<NewGroupPage />} />
          <Route path="/g/:id/:tab?" element={<GroupPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/ideas" element={<IdeasPage />} />
          <Route path="/curate" element={<CuratePage />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
      {/* режим вечеринки — на весь экран, без шапки и вкладок */}
      <Route element={<PartyShell />}>
        <Route element={<RequireAuth />}>
          <Route path="/party/:id" element={<PartyPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
