# Yume na Vercel com Neon

Esta pasta já contém a API para funções Node da Vercel, banco PostgreSQL na Neon e site estático em `public/`. O ambiente local com SQLite continua disponível para demonstração. A versão publicada usa outro banco; os pedidos locais não aparecem automaticamente na Neon.

## Publicar

1. Crie um projeto Neon e copie a **connection string** PostgreSQL com SSL. Crie um projeto Vercel apontando para esta pasta como **Root Directory** (`outputs/yume-demo`, se o repositório incluir a pasta pai). Use o preset **Other**. O arquivo `vercel.json` define as rotas.
2. Em **Environment Variables** do projeto Vercel, configure `DATABASE_URL`, `YUME_ADMIN_PASSWORD`, `YUME_SESSION_SECRET` e `PUBLIC_BASE_URL`. Use a URL HTTPS final do site em `PUBLIC_BASE_URL`, sem barra final. Gere uma senha e um segredo novos; a senha `yume2026` serve apenas para a demonstração local.
3. Faça o deploy. Na primeira chamada à API, as tabelas, os produtos e as configurações iniciais são criados. Abra `/admin`, entre com a senha escolhida e confira **Horários**, **Cardápio**, **Pedidos** e **Impressão**. Altere os valores provisórios antes de vender.
4. No painel, baixe **Yume Estação Online**. Extraia o ZIP em um computador Windows com a impressora instalada, abra `Conectar Yume Online.cmd`, informe a URL HTTPS do site, entre com a senha do painel e escolha impressora e papel de 80, 58 ou 50 mm. Mantenha a estação aberta para processar a fila.

Sem a estação conectada, os pedidos pagos ou com pagamento na entrega permanecem **Aguardando impressora** no banco e no painel. A estação busca a fila a cada 5 segundos, envia a comanda ao spooler do Windows e informa o resultado à API. Se uma tentativa ficar interrompida, o painel exige revisão antes da reimpressão, pois o Windows pode já ter aceitado o trabalho. O status **Enviado** confirma o envio ao spooler, não a saída física do papel.

## Pagamentos

`INFINITEPAY_HANDLE` (InfiniteTag) e `INFINITEPAY_API_KEY` são opcionais por enquanto. Sem elas, o checkout mostra apenas o fluxo de teste da InfinitePay, claramente identificado como simulação, além de pagamento na entrega. Após configurar a conta real, teste link, retorno e confirmação antes de atender clientes. O webhook público fica em `/api/payments/infinitepay/webhook`. A comanda de pedidos com pagamento online só entra na fila após a verificação do pagamento.

## Horários

O servidor usa `America/Sao_Paulo`: café regional, 06:30–09:30 de segunda a sábado e 07:00–10:00 em domingos e feriados; sushi e jantar, 18:00–23:00. Durante cada turno, o servidor entrega somente os produtos desse turno. Fora deles, entrega o catálogo completo para consulta e rejeita qualquer tentativa de checkout. O painel permite exceções de calendário e liberação manual.

## Dados e operação

As tabelas PostgreSQL guardam produtos, configurações, cupons, feriados editados, pedidos, histórico e a fila de impressão. Faça backups pela Neon. Para começar com o histórico local, será necessária uma migração planejada do SQLite antes da publicação; este pacote inicia com o catálogo atual e banco online novo. NFC-e não é emitida por esta demonstração: a comanda térmica é **não fiscal**.

Antes do deploy, `node tests/cloud.test.mjs` testa as consultas e rotas com um PostgreSQL embutido, sem alterar a Neon. A conexão com a Neon e a impressão física precisam ser conferidas no ambiente real após configurar as credenciais.

O aplicativo online fica em `public/downloads/Yume-Estacao-Online.zip`. Se preferir hospedar outro ZIP, defina `APP_DOWNLOAD_URL` com URL HTTPS. A versão local completa, com runtime Node, permanece em `downloads/Yume-Estacao-Windows.zip`.
