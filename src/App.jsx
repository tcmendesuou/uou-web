import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useOutletContext } from 'react-router-dom';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import Layout from './components/Layout';
import Login from './pages/Login';
import Landing from './pages/Landing';
import EntryGate from './pages/EntryGate';
import { TERMS_VERSION } from './lib/terms';
import Home from './pages/Home';
const Notificacoes = lazy(() => import('./pages/Notificacoes'));
const Chat = lazy(() => import('./pages/Chat'));
const Carteira = lazy(() => import('./pages/Carteira'));
const Perfil = lazy(() => import('./pages/Perfil'));
const Criar = lazy(() => import('./pages/Criar'));
const EmpresaPosts = lazy(() => import('./pages/EmpresaPosts'));
const Postar = lazy(() => import('./pages/Postar'));
const PerfilPublico = lazy(() => import('./pages/PerfilPublico'));
const Lives = lazy(() => import('./pages/Lives'));
const LiveViewer = lazy(() => import('./pages/LiveViewer'));
const LiveHost = lazy(() => import('./pages/LiveHost'));
const Configuracoes = lazy(() => import('./pages/Configuracoes'));
const Pagamentos = lazy(() => import('./pages/Pagamentos'));
const Empresa = lazy(() => import('./pages/Empresa'));
const EmpresaConfig = lazy(() => import('./pages/EmpresaConfig'));
const Equipe = lazy(() => import('./pages/Equipe'));
const EmpresaEmBreve = lazy(() => import('./pages/EmpresaEmBreve'));
const PostPublico = lazy(() => import('./pages/PostPublico'));
const ExcluirConta = lazy(() => import('./pages/ExcluirConta'));
const SegurancaInfantil = lazy(() => import('./pages/SegurancaInfantil'));
const EditorTeste = lazy(() => import('./pages/EditorTeste'));

// Página inicial: Lives. Quem está no modo Criador continua vendo o Dashboard (Home.jsx).
// A Home antiga segue guardada em /home, só não aparece mais no menu.
function IndexRoute() {
  const { isCreator } = useOutletContext();
  return isCreator ? <Home /> : <Navigate to="/lives" replace />;
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = carregando, null = deslogado
  // Portão de entrada: o que ainda falta resolver (termos, e-mail, @usuario)
  const [gate, setGate] = useState({ terms: false, email: false, handle: false, userData: null });

  useEffect(() => {
    // Só entra quem já tem cadastro (conta criada no App): se o login criar uma conta nova
    // sem documento em `users` (ex.: Entrar com Google), a pessoa é desconectada.
    const unsubscribe = onAuthStateChanged(auth, async (u) => {
      if (!u) { setUser(null); return; }
      // Google/Apple já vêm com e-mail verificado pelo provedor
      const trusted = u.providerData?.some((p) => p.providerId === 'google.com' || p.providerId === 'apple.com');
      let nextGate = { terms: true, email: !trusted && !u.emailVerified, handle: false, userData: null };
      try {
        const snap = await getDoc(doc(db, 'users', u.uid));
        if (snap.exists()) {
          const d = snap.data();
          nextGate = { terms: d.termsAcceptedVersion !== TERMS_VERSION, email: !trusted && !u.emailVerified, handle: !d.username, userData: d };
        }
        if (!snap.exists()) {
          await signOut(auth);
          window.alert('Não encontramos um cadastro do UOU para essa conta. O cadastro é feito pelo aplicativo UOU.');
          setUser(null);
          return;
        }
      } catch (err) {
        console.warn('[App] não foi possível checar o cadastro:', err?.message);
      }
      setGate(nextGate);
      setUser(u);
    });
    return unsubscribe;
  }, []);

  if (user === undefined) {
    return (
      <div style={styles.loading}>
        <p>Carregando...</p>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Suspense fallback={<div style={styles.loading}><p>Carregando...</p></div>}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        <Route
          path="/"
          element={
            user
              ? (gate.terms || gate.email || gate.handle
                  ? <EntryGate user={user} needs={gate} userData={gate.userData} onChange={(patch) => setGate((g) => ({ ...g, ...patch }))} />
                  : <Layout />)
              : <Landing />
          }
        >
          <Route index element={<IndexRoute />} />
          <Route path="home" element={<Home />} />

          {/* Modo Usuário */}
          <Route path="u/:userId" element={<PerfilPublico />} />
          <Route path="lives" element={<Lives />} />
          <Route path="lives/:liveId" element={<LiveViewer />} />
          <Route path="notificacoes" element={<Notificacoes />} />

          {/* Modo Criador */}
          <Route path="postar" element={<Postar />} />
          <Route path="transmitir/:liveId" element={<LiveHost />} />
          <Route path="criar" element={<Criar />} />
          <Route path="editor-teste" element={<EditorTeste />} />
          <Route path="carteira" element={<Carteira />} />
          <Route path="pagamentos" element={<Pagamentos />} />

          {/* Modo Usuário */}
          <Route path="perfil" element={<Perfil />} />
          <Route path="chat" element={<Chat />} />
          <Route path="configuracoes" element={<Configuracoes />} />
          <Route path="empresa" element={<Empresa />} />
          <Route path="empresa/configuracoes" element={<EmpresaConfig />} />
          <Route path="empresa/equipe" element={<Equipe />} />
          <Route path="empresa/posts" element={<EmpresaPosts />} />
          <Route path="empresa/:tab" element={<EmpresaEmBreve />} />
        </Route>
        <Route path="/p/:postId" element={<PostPublico />} />
        <Route path="/excluir-conta" element={<ExcluirConta />} />
        <Route path="/seguranca-infantil" element={<SegurancaInfantil />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

const styles = {
  loading: {
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    height: '100vh',
    backgroundColor: '#010208',
    color: '#52fa35',
    fontFamily: "'Plus Jakarta Sans', -apple-system, sans-serif",
  },
};
