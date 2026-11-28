// Formulário próprio: somente usuário e senha, sem cadastro público.
window.addEventListener("DOMContentLoaded", async () => {
  const form = document.getElementById("form-login");
  const info = document.getElementById("login-aviso");
  const botao = document.getElementById("login-entrar");
  try {
    await TCCAuth.iniciar();
    if (TCCAuth.logado()) {
      try {
        await TCCAuth.conferirAutorizacao();
        location.replace("./medidas.html");
        return;
      } catch { /* permitir sair ou tentar outra conta */ }
    }
  } catch {
    info.textContent = "Falha ao conectar ao serviço de autenticação. Atualize a página.";
    return;
  }
  form.addEventListener("submit", async evento => {
    evento.preventDefault();
    info.textContent = "";
    botao.disabled = true;
    const usuario = document.getElementById("login-usuario").value.trim();
    const senha = document.getElementById("login-senha").value;
    try {
      if (!usuario || !senha) throw new Error("Informe o usuário e a senha.");
      // ClerkJS 6 expõe o fluxo legado em Clerk.client.signIn,
      // e não em Clerk.signIn. Versões novas podem expor SignInFuture.
      const clerk = window.Clerk;
      const signInFuture = clerk.signIn;
      if (typeof signInFuture?.password === "function") {
        const resultado = await signInFuture.password({identifier: usuario, password: senha});
        if (resultado.error) throw resultado.error;
        if (signInFuture.status !== "complete") throw new Error(
          "A conta exige uma etapa adicional de verificação. Consulte o Clerk.");
        await signInFuture.finalize();
      } else {
        const signIn = clerk.client?.signIn;
        if (typeof signIn?.create !== "function")
          throw new Error("O serviço de login ainda não está pronto. Recarregue a página.");
        const tentativa = await signIn.create({
          identifier: usuario, password: senha, strategy: "password"
        });
        if (tentativa.status !== "complete" || !tentativa.createdSessionId)
          throw new Error("A conta exige uma etapa adicional de verificação. Consulte o Clerk.");
        await clerk.setActive({session: tentativa.createdSessionId});
      }
      document.getElementById("login-senha").value = "";
      await TCCAuth.conferirAutorizacao();
      location.replace("./medidas.html");
    } catch (erro) {
      const codigo = erro?.errors?.[0]?.code;
      info.textContent = codigo?.startsWith("form_password") || codigo === "form_identifier_not_found"
        ? "Usuário ou senha inválidos." :
        (erro?.errors?.[0]?.longMessage || erro?.message || "Não foi possível entrar.");
    } finally {
      botao.disabled = false;
    }
  });
});
