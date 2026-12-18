# Punhetômetro

Aplicação Express com persistência local em JSON, senhas armazenadas como hashes,
MFA TOTP para administradores, e-mail transacional e uploads privados.
A interface inclui visão geral, calendário, histórico, gráficos, membros,
relatórios mensais, dicionário e gerenciamento administrativo.
Na lista de membros, o indicador mostra presença recente: uma sessão com atividade
nos últimos dois minutos aparece como online; sem atividade recente, aparece offline.
Os registros aceitam data no formato brasileiro dd/mm/aaaa e incluem a categoria
"Transa". Uma atividade pode ter várias ações (por exemplo, Clássica e Transa).
Com três ou mais pessoas confirmadas, a categoria "Orgia" é acrescentada sem
substituir as ações registradas; todas aparecem nos gráficos e no histórico dos
participantes confirmados. Ao marcar uma atividade como compartilhada, é possível
convidar vários membros, que confirmam a participação individualmente.
O perfil permite editar nome e usuário, adicionar tags, escolher entre cores
predefinidas ou uma cor personalizada para os gráficos e enviar uma foto com
corte e zoom. Cores não se repetem entre pessoas do mesmo grupo; contas novas
recebem uma cor disponível. Em Membros, o gráfico pode comparar todos ou apenas
as pessoas marcadas. As configurações incluem tema
claro/escuro/sistema, posição da navegação, tipo de gráfico, sons, animações,
contraste e tamanho do texto. A interface usa Nunito nos textos e Unbounded nos
títulos, números destacados e setas, com fallback para fontes do sistema.

## Desenvolvimento local

1. Instale Node.js 22 ou superior.
2. Copie `.env.example` para `.env` e gere valores aleatórios para `SESSION_SECRET`,
   `RATE_LIMIT_SECRET` (mínimo 32 caracteres) e `MFA_ENCRYPTION_KEY` (32 bytes em base64).
3. Execute `npm ci`.
4. Provisione o primeiro administrador por variáveis de ambiente. O bootstrap não
   exige nem usa e-mail:

```powershell
$env:ADMIN_USERNAME='admin'
$env:ADMIN_DISPLAY_NAME='Administrador'
$env:ADMIN_PASSWORD='uma-senha-forte-com-12-ou-mais-caracteres'
npm run admin:provision
```

5. Execute `npm run dev` e acesse `http://127.0.0.1:8000`.

### Acesso por outro dispositivo na mesma rede

Para desenvolvimento em uma rede Wi-Fi privada, mantenha `HOST=0.0.0.0` no `.env`
e reinicie o servidor. No outro dispositivo, abra `http://<IPv4-do-computador>:8000`
(por exemplo, o IPv4 mostrado por `ipconfig`). O login e as operações continuam
protegidos por sessão e CSRF; em desenvolvimento, a aplicação aceita a origem
do próprio endereço usado pelo navegador.

Use somente em uma rede privada confiável. Não encaminhe a porta 8000 no roteador
nem use esse acesso HTTP em Wi-Fi público; acesso pela internet exige HTTPS,
proxy confiável e configuração de produção.

Os dados, inclusive hashes de senha, sessões e registros pessoais, ficam em
`database/data.json` (ou no caminho de `JSON_DB_PATH`). O conteúdo JSON não é
criptografado; proteja o arquivo e seus backups contra leitura. Arquivos JSON da
pasta `database` são ignorados pelo Git e pelo Docker. O sistema armazena somente
hashes de senha e nunca permite que o administrador veja senhas existentes.

O armazenamento JSON é indicado para desenvolvimento e uma única instância do app.
Não execute várias instâncias/processos compartilhando o mesmo arquivo. Para uso
com várias instâncias ou produção, escolha um banco transacional e armazenamento
apropriado; JSON não oferece as mesmas garantias de concorrência e recuperação.

## Serviços externos

- E-mail transacional opcional para convites antigos: `SMTP_HOST`, `SMTP_PORT`,
  `SMTP_USER`, `SMTP_PASSWORD` e `SMTP_FROM`. Usuários criados pelo painel recebem
  senha diretamente e não dependem de e-mail.
- Sem SMTP em desenvolvimento, os e-mails de teste (incluindo links com token)
  são impressos no terminal local; configure SMTP para entrega real. Não use esse
  modo de desenvolvimento em produção.
- Em desenvolvimento, uploads ficam em `database/uploads/private` e só são
  servidos por rotas autenticadas. Para armazená-los em S3 compatível, configure
  `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` e
  `S3_SECRET_ACCESS_KEY`.
- Em produção, o armazenamento privado S3 é obrigatório.
- Produção: `APP_ORIGIN` deve ser a origem HTTPS e `TRUST_PROXY=1` somente atrás
  de um proxy confiável corretamente configurado.
- Não altere `MFA_ENCRYPTION_KEY` depois de ativar MFA sem migrar os segredos.

## Administrador

O primeiro administrador pode ser criado somente pelo script local de
provisionamento, com nome de usuário e senha, e entra sem configuração adicional.
Forneça a senha inicial somente por variável de ambiente no provisionamento, nunca
no frontend ou no repositório. Remova as variáveis `ADMIN_*` do ambiente após o
uso. No painel, o administrador pode criar, editar, bloquear, desbloquear, excluir
e redefinir as senhas dos usuários. Senhas existentes nunca são reveladas.

## Docker

Construa a imagem e monte um volume persistente em `/app/database` para os dados
JSON e, no modo local, para `database/uploads/private`. O `.dockerignore` impede
que dados e fotos privados entrem na imagem. Forneça as variáveis do `.env` ao
iniciar o container; nunca inclua o arquivo `.env` na imagem. Em produção, os
uploads ficam no armazenamento S3 privado configurado.

## Backup e validação

Pare o servidor antes de copiar `database/data.json`; proteja o backup como dado
pessoal. Faça backup de `database/uploads/private` no modo local ou do
armazenamento privado S3 em produção, e mantenha separadamente as chaves de MFA
e as credenciais externas.

Execute `npm test`. Antes de publicar, valide cadastro/login, sessão, isolamento de
dados, MFA, rate limits, persistência após reiniciar, envio de e-mail, uploads e
restauração do backup. O início do servidor, por si só, não valida esses serviços.
