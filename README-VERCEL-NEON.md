# Yume na Vercel com Neon

Esta pasta já contém a API para funções Node da Vercel, banco PostgreSQL na Neon e site estático em `public/`. O ambiente local com SQLite continua disponível para demonstração. A versão publicada usa outro banco; os pedidos locais não aparecem automaticamente na Neon.

## Publicar

1. Crie um projeto Neon e copie a **connection string** PostgreSQL com SSL. Crie um projeto Vercel apontando para esta pasta como **Root Directory** (`outputs/yume-demo`, se o repositório incluir a pasta pai). Use o preset **Other**. O arquivo `vercel.json` define as rotas.
2. Em **Environment Variables** do projeto Vercel, configure `DATABASE_URL`, `YUME_ADMIN_PASSWORD`, `YUME_SESSION_SECRET` e `PUBLIC_BASE_URL`. Use a URL HTTPS final do site em `PUBLIC_BASE_URL`, sem barra final. Gere um segredo novo para a sessão.
3. Faça o deploy. Na primeira chamada à API, as tabelas, os produtos e as configurações iniciais são criados. Abra `/admin`, entre com a senha escolhida e confira **Horários**, **Cardápio**, **Pedidos** e **Impressão**. Altere os valores provisórios antes de vender.
4. Em **Impressão**, clique em **Conectar pelo site**, no computador da cozinha. Escolha 80 ou 58 mm, entre com a senha do painel e mantenha a aba aberta. O navegador abre o diálogo de impressão para cada comanda; após conferir o papel, confirme no site. Como opção, baixe **Yume Estação Online**: extraia o ZIP no Windows, abra `Yume Estação.exe`, informe a senha e escolha a impressora e o papel de 80 ou 58 mm. O aplicativo usa a mesma fila e pode imprimir sem o diálogo do navegador.

Sem uma estação conectada, os pedidos liberados permanecem **Aguardando impressora** no banco e no painel. O site e o aplicativo buscam a mesma fila a cada 5 segundos; cada trabalho é reservado uma única vez. No navegador, a equipe confirma o papel antes de concluir a comanda. O aplicativo informa o envio ao spooler, que não comprova a saída física do papel. Se uma tentativa ficar interrompida, o painel exige revisão antes da reimpressão.

## Pagamentos

A InfiniteTag `eudes-junior12` é editável em **Painel > Pagamentos**. Para ativar o checkout online, habilite Checkout Integrado na conta InfinitePay e cadastre `INFINITEPAY_API_KEY` nas variáveis de produção da Vercel. A chave nunca é enviada ao navegador nem salva no painel. Até lá, o cliente só pode escolher dinheiro na entrega ou retirada. O webhook público fica em `/api/payments/infinitepay/webhook`; confirmação verificada inicia preparo e envia a comanda. Para dinheiro, o preparo e a impressão começam na criação do pedido, e o valor de troco informado aparece na comanda.

## Horários

O servidor usa `America/Sao_Paulo`: café regional, 06:30–09:30 de segunda a sábado e 07:00–10:00 em domingos e feriados; sushi e jantar, 18:00–23:00. Durante cada turno, o servidor entrega somente os produtos desse turno. Fora deles, entrega o catálogo completo para consulta e rejeita qualquer tentativa de checkout. O painel permite exceções de calendário e liberação manual.

## Dados e operação

As tabelas PostgreSQL guardam produtos, configurações, cupons, feriados editados, pedidos, histórico e a fila de impressão. Faça backups pela Neon. Para começar com o histórico local, será necessária uma migração planejada do SQLite antes da publicação; este pacote inicia com o catálogo atual e banco online novo. NFC-e não é emitida por esta demonstração: a comanda térmica é **não fiscal**.

Antes do deploy, `node tests/cloud.test.mjs` testa as consultas e rotas com um PostgreSQL embutido, sem alterar a Neon. A conexão com a Neon e a impressão física precisam ser conferidas no ambiente real após configurar as credenciais.

O aplicativo online fica em `public/downloads/Yume-Estacao-Online.zip`. Se preferir hospedar outro ZIP, defina `APP_DOWNLOAD_URL` com URL HTTPS. A versão local completa, com runtime Node, permanece em `downloads/Yume-Estacao-Windows.zip`.
