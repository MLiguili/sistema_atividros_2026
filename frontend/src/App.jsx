import React from 'react';
import { BrowserRouter as Router, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ProvedorAutenticacao, useAutenticacao } from './context/ContextoAutenticacao';
import { ProvedorToast } from './context/ContextoToast';
import ToastRegion from './components/ui/ToastRegion';
import Layout from './components/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Estoque from './pages/Estoque';
import TabelasPreco from './pages/TabelasPreco';
import Clientes from './pages/Clientes';
import Pedidos from './pages/Pedidos';
import PedidosTv from './pages/PedidosTv';
import Calculadora from './pages/Calculadora';

/**
 * Protege rotas autenticadas redirecionando visitantes não logados para /login,
 * preservando o caminho de origem via `?redirect=` quando aplicável.
 *
 * @param {{ children: React.ReactNode }} props Conteúdo protegido.
 * @returns {JSX.Element} Conteúdo autenticado ou redirecionamento.
 */
const RotaProtegida = ({ children }) => {
  const { usuario, carregando } = useAutenticacao();
  const location = useLocation();
  if (carregando) {
    return (
      <div className="at-state" role="status">
        Carregando sessão...
      </div>
    );
  }
  if (!usuario) {
    const destinoAtual = `${location.pathname}${location.search || ''}`;
    const alvoLogin =
      destinoAtual &&
      destinoAtual !== '/' &&
      destinoAtual.startsWith('/') &&
      !destinoAtual.startsWith('//') &&
      !destinoAtual.startsWith('/login')
        ? `/login?redirect=${encodeURIComponent(destinoAtual)}`
        : '/login';
    return <Navigate to={alvoLogin} replace />;
  }
  return children;
};

/**
 * Define a tela inicial de acordo com o viewport no acesso à rota raiz '/':
 * redireciona para /calculadora apenas no mobile (<= 767px) e mantém o Painel Geral no desktop.
 *
 * @returns {JSX.Element} Painel Geral no desktop ou redirecionamento para /calculadora no mobile.
 */
export const RotaInicial = () => {
  const isMobile =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(max-width: 767px)').matches;
  if (isMobile) {
    return <Navigate to="/calculadora" replace />;
  }
  return (
    <Layout>
      <Dashboard />
    </Layout>
  );
};

/**
 * Componente raiz do sistema Atividros configurando provedores, rotas e região de toasts.
 *
 * @returns {JSX.Element} Árvore principal da aplicação.
 */
function App() {
  return (
    <ProvedorAutenticacao>
      <ProvedorToast>
        <Router>
          <Routes>
            <Route path="/login" element={<Login />} />
            <Route path="/" element={<RotaProtegida><RotaInicial /></RotaProtegida>} />
            <Route path="/dashboard" element={<RotaProtegida><Layout><Dashboard /></Layout></RotaProtegida>} />
            <Route path="/estoque" element={<RotaProtegida><Layout><Estoque /></Layout></RotaProtegida>} />
            <Route path="/precos" element={<RotaProtegida><Layout><TabelasPreco /></Layout></RotaProtegida>} />
            <Route path="/clientes" element={<RotaProtegida><Layout><Clientes /></Layout></RotaProtegida>} />
            <Route path="/pedidos" element={<RotaProtegida><Layout><Pedidos /></Layout></RotaProtegida>} />
            <Route path="/pedidos/tv" element={<RotaProtegida><PedidosTv /></RotaProtegida>} />
            <Route path="/calculadora" element={<RotaProtegida><Layout><Calculadora /></Layout></RotaProtegida>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Router>
        <ToastRegion />
      </ProvedorToast>
    </ProvedorAutenticacao>
  );
}

export default App;
