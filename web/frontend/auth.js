// Autenticação Clerk — JavaScript puro. Somente a Publishable Key é pública.
const TCCAuth = (() => {
  const API = (window.TCC_API_URL || "").replace(/\/$/, "");
  const loginUrl = "./login.html";
  let carregamento;
  let autorizado = false;

  const clerk = () => window.Clerk;
  const logado = () => Boolean(clerk()?.user && clerk()?.session);

  async function iniciar() {
    if (!carregamento) carregamento = (async () => {
      if (!clerk()) throw new Error("Não foi possível carregar o Clerk.");
      await clerk().load();
      return clerk();
    })();
    return carregamento;
  }
  function redirecionarLogin() {
    if (!location.pathname.endsWith("/login.html")) location.replace(loginUrl);
  }
  async function token() {
    const sessao = clerk()?.session;
    if (!sessao) throw new Error("Sessão não encontrada.");
    const jwt = await sessao.getToken();
    if (!jwt) throw new Error("Sessão expirada.");
    return jwt;
  }
  async function apiFetch(url, options = {}) {
    const jwt = await token();
    const headers = new Headers(options.headers || {});
    headers.set("Authorization", "Bearer " + jwt);
    const resposta = await fetch(url, { ...options, headers, cache: "no-store" });
    if (resposta.status === 401 || resposta.status === 403) {
      autorizado = false;
      // Não mostrar dados antigos quando a sessão deixa de ser válida.
      if (!location.pathname.endsWith("/login.html")) redirecionarLogin();
    }
    return resposta;
  }
  async function conferirAutorizacao() {
    const resposta = await apiFetch(API + "/api/auth/me");
    if (!resposta.ok) throw new Error(
      resposta.status === 503 ? "Autenticação ainda não configurada no Worker." :
      "Este usuário não está autorizado a acessar as medições.");
    autorizado = true;
    return resposta.json();
  }
  async function requireAuth() {
    try {
      await iniciar();
      if (!logado()) { redirecionarLogin(); return false; }
      await conferirAutorizacao();
      mostrarUsuario();
      document.body.classList.remove("auth-pendente");
      return true;
    } catch (e) {
      console.error("Autenticação:", e.message);
      if (logado()) {
        const erro = document.getElementById("auth-erro");
        if (erro) { erro.hidden = false; erro.textContent = e.message; }
      } else redirecionarLogin();
      return false;
    }
  }
  function mostrarUsuario() {
    const container = document.getElementById("usuario-clerk");
    if (!container || !logado() || !autorizado) return;
    const usuario = clerk().user;
    const nome = usuario.username || usuario.firstName || "Usuário";
    const nomeEl = document.getElementById("usuario-nome");
    const btn = document.getElementById("usuario-botao");
    const menu = document.getElementById("usuario-menu");
    if (nomeEl) nomeEl.textContent = nome;
    if (btn) {
      btn.title = "Usuário conectado: " + nome;
      btn.setAttribute("aria-label", "Abrir opções de " + nome);
      btn.addEventListener("click", () => {
        menu.hidden = !menu.hidden;
        btn.setAttribute("aria-expanded", String(!menu.hidden));
      });
    }
    document.getElementById("usuario-sair")?.addEventListener("click", async () => {
      try { await clerk().signOut(); location.replace(loginUrl); }
      catch { alert("Não foi possível encerrar a sessão. Tente novamente."); }
    });
    document.addEventListener("click", (evento) => {
      if (!container.contains(evento.target)) {
        menu.hidden = true;
        btn?.setAttribute("aria-expanded", "false");
      }
    });
    container.hidden = false;
  }
  return { iniciar, logado, requireAuth, token, apiFetch, conferirAutorizacao };
})();
window.TCCAuth = TCCAuth;
