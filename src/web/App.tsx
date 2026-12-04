import { Component, useEffect, type ReactNode } from 'react';
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Header } from './components/Header';
import { Snow } from './components/Snow';
import { Spinner } from './components/Ui';
import { Illu } from './components/Illustrations';
import { useMe } from './lib/hooks';
import { useTitle } from './lib/title';
import { AuthPage } from './pages/Auth';
import { HomePage } from './pages/Home';
import { NewGroupPage } from './pages/NewGroup';
import { JoinPage } from './pages/Join';
import { GroupPage } from './pages/Group';
import { ProfilePage } from './pages/Profile';
import { IdeasPage } from './pages/Ideas';
import { CuratePage } from './pages/Curate';

class Boundary extends Component<{ children: ReactNode }, { err: boolean }> {
  state = { err: false };
  static getDerivedStateFromError() {
    return { err: true };
  }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <div className="card center-text shell-state">
        <Illu name="garland-broken" size={140} />
        <h2>Что-то пошло не так</h2>
        <p className="muted">Обновите страницу — все данные на месте.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          Обновить
        </button>
      </div>
    );
  }
}

/** При переходе на другой экран — наверх: иначе страница остаётся на прокрутке предыдущей. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Shell() {
  return (
    <>
      <ScrollToTop />
      <a className="skip-link" href="#main">
        К содержимому
      </a>
      <Snow />
      <Header />
      <main className="page" id="main" tabIndex={-1}>
        <Boundary>
          <Outlet />
        </Boundary>
      </main>
      <footer className="foot">С Новым годом! Пары знает только Санта.</footer>
    </>
  );
}

function RequireAuth() {
  const { data, isPending, isError, refetch } = useMe();
  const loc = useLocation();
  if (isPending) return <Spinner label="Заходим…" />;
  if (isError)
    return (
      <div className="card center-text shell-state">
        <Illu name="garland-broken" size={140} />
        <h2>Не достучались до Северного полюса</h2>
        <p className="muted">Проверьте интернет и попробуйте ещё раз.</p>
        <button className="btn btn-primary" onClick={() => refetch()}>
          Повторить
        </button>
      </div>
    );
  if (!data) return <Navigate to={`/auth?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  return <Outlet />;
}

function NotFound() {
  useTitle('Страница не найдена');
  return (
    <div className="card center-text shell-state">
      <Illu name="lost-reindeer" size={160} />
      <h2>Тут никого нет</h2>
      <p className="muted">Такой страницы не существует.</p>
      <Link className="btn btn-primary" to="/">
        На главную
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
    </Routes>
  );
}
