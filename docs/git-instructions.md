# Uso do Git — distribuição acadêmica

Esta edição contém uma cópia independente do código, sem o histórico de desenvolvimento original. A branch padrão é `main`. Não utilize esta cópia para publicar alterações na instalação privada do autor.

## Antes de qualquer commit

```bash
git status
git diff
git add <arquivos-revisados>
git diff --cached
git diff --cached --name-only
```

Verifique se nenhuma credencial, configuração particular, planilha ou backup foi incluído. O `.gitignore` não retira arquivos já versionados. Execute os testes em `web/backend` com `npm test`.

## Registrar alterações

```bash
git commit -m "docs: atualiza documentacao"
git push
```

Use o padrão Conventional Commits quando conveniente (`feat`, `fix`, `docs`, `test`, `refactor`, `chore`). Verifique `git remote -v` antes de enviar alterações. O repositório que recebe o push deve ser o seu, e não o original privado.
