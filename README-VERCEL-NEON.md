# Yume na Vercel com Neon

Esta pasta já contém a API para funções Node da Vercel, banco PostgreSQL na Neon e site estático em `public/`. O ambiente local com SQLite continua disponível para demonstração. A versão publicada usa outro banco; os pedidos locais não aparecem automaticamente na Neon.

## Publicar

1. Crie um projeto Neon e copie a **connection string** PostgreSQL com SSL. Crie um projeto Vercel apontando para esta pasta como **Root Directory** (`outputs/yume-demo`, se o repositório incluir a pasta pai). Use o preset **Other**. O arquivo `vercel.json` define as rotas.
2. Em **Environment Variables** do projeto Vercel, configure `DATABASE_URL`, `YUME_ADMIN_PASSWORD`, `YUME_SESSION_SECRET` e `PUBLIC_BASE_URL`. Use a URL HTTPS final do site em `PUBLIC_BASE_URL`, sem barra final. Gere um segredo novo para a sessão.
3. Faça o deploy. Na primeira chamada à API, as tabelas, os produtos e as configurações iniciais são criados. Abra `/admin`, entre com a senha escolhida e confira **Horários**, **Cardápio**, **Pedidos** e **Impressão**. Altere os valores provisórios antes de vender.
4. No computador da cozinha, baixe e abra **Yume Estação Online**, instale a impressora no Windows e entre com a senha do painel. O aplicativo detecta as impressoras instaladas e fica na bandeja do Windows. Em **Impressão** no painel online, selecione a impressora e salve; use 80 mm para a Elgin i7 Plus. A aba do site pode ser fechada enquanto o aplicativo e o computador permanecerem ligados. Faça uma comanda de teste e confirme a saída do papel. A alternativa **Estação web** exige uma aba aberta e acesso USB pelo navegador ou confirmação manual por trabalho.

Sem uma estação conectada, os pedidos liberados permanecem **Aguardando impressora** no banco e no painel. O aplicativo e a estação web alternativa buscam a mesma fila a cada 5 segundos; cada trabalho é reservado uma única vez. O painel registra o envio ao Windows, mas isso não comprova a saída física do papel. Se uma tentativa falhar, confira a impressora e o histórico antes de reenviar para evitar duplicação.

## Pagamentos

A InfiniteTag dos pedidos dos clientes é editável em **Painel > Pagamentos**. `INFINITEPAY_API_KEY` pertence exclusivamente à conta Yume e não deve ser alterada para cobrar o serviço do site. O webhook público dos pedidos fica em `/api/payments/infinitepay/webhook`; confirmação verificada inicia preparo e envia a comanda. Para dinheiro, o preparo e a impressão começam na criação do pedido, e o valor de troco informado aparece na comanda.

**Mensalidades do site:** a aba administrativa apresenta 12 parcelas de R$ 130,00, de novembro de 2026 a outubro de 2027. A primeira consta como paga por fora. Para as próximas, crie uma API Key de Checkout Integrado na conta `$eudes-junior12` e cadastre-a apenas como `YUME_BILLING_INFINITEPAY_API_KEY` na produção da Vercel. Configure `PUBLIC_BASE_URL` com o domínio oficial e faça um redeploy. A cobrança segue para o checkout da InfinitePay e retorna ao painel; o webhook `/api/billing/infinitepay/webhook` só marca a parcela como paga após conferir a transação, o identificador e o valor de R$ 130,00 na API da operadora. As mensalidades ficam em tabela separada e não compõem o faturamento do restaurante.

## Avisos por e-mail

Na conta Resend que já possui `yumeculinariaoriental.com.br` verificado, crie uma API Key com permissão de envio. Cadastre `RESEND_API_KEY` nas variáveis de **produção** da Vercel, sem enviá-la por chat ou colocá-la no repositório. `YUME_OWNER_EMAIL` define o destinatário (padrão: `controledevendasyume@gmail.com`) e `RESEND_FROM_EMAIL` define o remetente (padrão: `Yume <pedidos@yumeculinariaoriental.com.br>`). Após alterar variáveis, faça um novo deploy.

O servidor registra avisos em uma fila persistente e tenta novamente quando o painel é consultado. Uma venda online gera e-mail somente depois da confirmação via InfinitePay; se a operadora fornecer o `receipt_url` após o retorno, um segundo e-mail envia o link do comprovante. O pagamento registrado pelo atendente ao fechar uma mesa também gera o resumo da conta. Pagamentos em dinheiro na entrega ainda não possuem confirmação de recebimento no sistema e não são descritos como venda paga. Os resumos e comandas não são notas fiscais.

As fotos enviadas em **Painel > Cardápio** são reduzidas no navegador (até 600 KB por imagem) e guardadas na tabela `product_images` da Neon. O produto armazena apenas URLs `/api/images/<id>`; cada produto aceita até cinco fotos. A mesma rota e tabela funcionam no SQLite do localhost. Desativar oculta o produto do cardápio sem apagar seu cadastro; excluir remove o cadastro, preservando os itens já registrados nos pedidos antigos.

## Horários

O servidor usa `America/Sao_Paulo`: café regional, 06:30–09:30 de segunda a sábado e 07:00–10:00 em domingos e feriados; sushi e jantar, 18:00–23:00. Durante cada turno, o servidor entrega somente os produtos desse turno. Fora deles, entrega o catálogo completo para consulta e rejeita qualquer tentativa de checkout. O painel permite exceções de calendário e liberação manual.

## Dados e operação

As tabelas PostgreSQL guardam produtos, configurações, cupons, feriados editados, pedidos, histórico e a fila de impressão. Faça backups pela Neon. Para começar com o histórico local, será necessária uma migração planejada do SQLite antes da publicação; este pacote inicia com o catálogo atual e banco online novo. NFC-e não é emitida por esta demonstração: a comanda térmica é **não fiscal**.

Antes do deploy, `node tests/cloud.test.mjs` testa as consultas e rotas com um PostgreSQL embutido, sem alterar a Neon. A conexão com a Neon e a impressão física precisam ser conferidas no ambiente real após configurar as credenciais.

O instalador Windows fica em `public/downloads/Yume-Estacao-Instalador.exe` e é entregue por `/download-app`. Ele instala para o usuário atual, registra início automático no Windows e mantém a estação na bandeja. O ZIP portátil permanece em `public/downloads/Yume-Estacao-Online.zip` como alternativa manual. A versão local completa, com runtime Node, permanece em `downloads/Yume-Estacao-Windows.zip`.
