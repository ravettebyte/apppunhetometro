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
- Em produção, configure SMTP para que convites e recuperação de senha por e-mail
  sejam entregues. O login de contas já provisionadas não depende de SMTP.
- Em desenvolvimento, uploads ficam em `database/uploads/private` e só são
  servidos por rotas autenticadas. Para armazená-los em S3 compatível, configure
  `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID` e
  `S3_SECRET_ACCESS_KEY`.
- Em produção, configure S3 ou use um disco persistente para o armazenamento
  privado; sistemas de arquivos efêmeros perdem fotos após reiniciar.
- Produção: `APP_ORIGIN` deve ser a origem HTTPS e `TRUST_PROXY=1` somente atrás
  de um proxy confiável corretamente configurado.
- Não altere `MFA_ENCRYPTION_KEY` depois de ativar MFA sem migrar os segredos.

## Administrador

O primeiro administrador pode ser criado pelo script de provisionamento ou,
quando as três variáveis `ADMIN_*` estiverem configuradas, na inicialização do
servidor. O bootstrap só cria uma conta quando ainda não existe administrador e
nunca substitui sua senha. Forneça a senha inicial somente por variável secreta
no serviço do backend, nunca no frontend ou no repositório. No painel, o
administrador pode criar, editar, bloquear, desbloquear, excluir e redefinir as
senhas dos usuários. Senhas existentes nunca são reveladas.

## Docker

Construa a imagem e monte um volume persistente em `/app/database` para os dados
JSON e, no modo local, para `database/uploads/private`. O `.dockerignore` impede
que dados e fotos privados entrem na imagem. Forneça as variáveis do `.env` ao
iniciar o container; nunca inclua o arquivo `.env` na imagem. Em produção, os
uploads ficam no armazenamento S3 privado configurado.

## Frontend no Netlify

O Netlify publica o frontend e encaminha `/api/*` para o backend Express. O
backend precisa ficar em um serviço Node/Docker com armazenamento persistente;
Netlify Functions não preservam o arquivo JSON e as sessões entre execuções.

O `render.yaml` fornece um Blueprint para hospedar a API Express no Render com
disco persistente para o banco e arquivos privados. O plano Starter do Render é
pago e necessário para o disco persistente.

1. Crie o site Netlify conectado a este repositório. O build exige a API e pode
   falhar até as etapas seguintes estarem concluídas; isso evita publicar um
   login que não consegue acessar o backend. Anote a URL Netlify atribuída ao
   site para usar como `APP_ORIGIN`.
2. No Render, crie um Blueprint a partir do mesmo repositório e selecione
   `render.yaml`. Informe a URL HTTPS do site Netlify em `APP_ORIGIN` e defina
   `ADMIN_PASSWORD` como segredo no formulário do Render. O Blueprint gera as
   chaves de sessão, rate limit e MFA e monta um disco persistente. A conta inicial
   `r4vett3` é criada automaticamente somente quando o banco ainda não contém
   administrador; a senha não é escrita no código.
3. Após o serviço do Render ficar saudável, copie sua URL HTTPS para
   `BACKEND_URL` nas variáveis do Netlify. Habilite essa variável para build e
   Functions e publique novamente. O build consulta `/health/ready` e só
   publica quando o backend responde como pronto.

O proxy preserva os cookies de sessão e encaminha origem e token CSRF. Sem
`BACKEND_URL`, a API retorna uma mensagem JSON explícita em vez da página HTML
de erro 404 do Netlify. Antes de publicar, o build valida `BACKEND_URL` e exige
que `/health/ready` responda `{"status":"ready"}`; assim, um deploy com API
ausente ou indisponível é interrompido em vez de publicar um login quebrado.
Não publique a pasta raiz do repositório como conteúdo estático.

O usuário administrador pertence ao banco persistente do backend, não ao site
estático. Preserve o mesmo volume/banco ao trocar de deploy. No Blueprint Render,
o administrador inicial é criado na primeira inicialização usando
`ADMIN_USERNAME`, `ADMIN_DISPLAY_NAME` e `ADMIN_PASSWORD`; o bootstrap não
substitui uma conta existente. Nunca coloque a senha em `netlify.toml`, no
repositório ou nas variáveis públicas do frontend.

## Backup e validação

Pare o servidor antes de copiar `database/data.json`; proteja o backup como dado
pessoal. Faça backup de `database/uploads/private` no modo local ou do
armazenamento privado S3 em produção, e mantenha separadamente as chaves de MFA
e as credenciais externas.

Execute `npm test`. Antes de publicar, valide cadastro/login, sessão, isolamento de
dados, MFA, rate limits, persistência após reiniciar, envio de e-mail, uploads e
restauração do backup. O início do servidor, por si só, não valida esses serviços.
