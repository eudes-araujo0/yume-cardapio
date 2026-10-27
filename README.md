# Yume — demonstração local

Site e estação administrativa do restaurante Yume em Palmares/PE, com cardápio, carrinho, acompanhamento automático e fila de impressão. Localmente, os pedidos são persistidos em SQLite; para publicar com Vercel e Neon, consulte [README-VERCEL-NEON.md](README-VERCEL-NEON.md). O catálogo japonês e seus preços vieram do PDF enviado pelo restaurante. Quatro pratos regionais estão marcados com preço provisório, editável no painel.

## Abrir a demonstração

O servidor está em `http://localhost:4173`. O cardápio exclusivo fica em `http://localhost:4173/cardapio` e o painel em `http://localhost:4173/admin`.

Senha inicial do painel: **`yume2026`**. Para alterar antes de iniciar, defina a variável de ambiente `YUME_ADMIN_PASSWORD`. O servidor escuta somente em `127.0.0.1`.

Para iniciar pelo código fonte, instale Node.js 24 ou superior e execute nesta pasta:

```powershell
node server.js
```

O aplicativo Windows portátil está em `downloads/Yume-Estacao-Windows.zip`. Extraia tudo e clique em **Iniciar Yume.cmd**. Ele abre uma janela própria para entrar no painel, escolher impressora e papel, ver pedidos, situação do pagamento e da cozinha, prévia textual da comanda e avançar manualmente o pedido. A estação e o site compartilham o mesmo servidor local e banco SQLite. O pacote inclui o runtime Node, sem exigir instalação separada. Para conectar a estação ao site publicado, use **Conectar Yume Online.cmd** ou baixe o pacote leve `public/downloads/Yume-Estacao-Online.zip`. Consulte `LEIA-ME-APP.txt` para operação e encerramento. O painel também oferece o download do aplicativo.

## Horários e pedidos

O turno automático usa o fuso `America/Sao_Paulo`:

| Horário | Cardápio disponível |
| --- | --- |
| Segunda a sábado, 06:30 até antes de 09:30 | Café da manhã regional e bebidas |
| Domingos e feriados, 07:00 até antes de 10:00 | Café da manhã regional e bebidas |
| Após a manhã até antes de 18:00 | Pedidos fechados |
| 18:00 até antes de 23:00 | Sushi, jantar regional, pratos quentes e bebidas |
| 23:00 até a próxima abertura | Pedidos fechados |

O modo padrão é **Automático**. A página inicial, as fotos, os textos, a navegação e o cardápio inteiro mudam juntos na abertura de cada turno. Durante o café da manhã, somente produtos regionais e bebidas da manhã são exibidos; à noite, somente sushi, jantar e bebidas da noite. A página aberta no navegador atualiza no limite do horário sem recarregar. Fora do horário, a rota inicial abre o cardápio completo de consulta, sem fotos de sushi no destaque; os pratos dos dois turnos aparecem com filtros, e o checkout fica indisponível com o próximo horário de abertura. O servidor valida o período também no checkout, mesmo quando alguém mantém uma página antiga aberta. Em **Horários**, o dono pode liberar manualmente um turno, fechar pedidos, editar a programação e cadastrar exceções por data.

O calendário considera feriados nacionais, a Data Magna de Pernambuco (6 de março) e os feriados municipais de Palmares definidos na Lei 2.168/2018: 9 e 24 de junho, terceira segunda-feira de julho e 8 de dezembro. A Sexta-feira Santa é calculada a cada ano. Pontos facultativos não entram automaticamente. Uma exceção cadastrada no painel prevalece para aquela data. Horários de domingo e feriado são editáveis separadamente.

Fontes do calendário: [Lei Municipal 2.168/2018 no Diário Oficial dos Municípios de PE](https://www-storage.voxtecnologia.com.br/?f=365&i=publicado_56399_2018-10-04_3c465e8e72f8337bfd2636dad19e043b.pdf&m=sigpub.publicacao), [Portaria MGI 11.460/2025 para 2026](https://www.gov.br/gestao/pt-br/acesso-a-informacao/institucional/atos-normativos/2025/2025-portarias) e [comunicado da Prefeitura de Palmares sobre a Data Magna](https://palmares.pe.gov.br/noticias/geral/-comunicado-feriado-estadual).

O acompanhamento usa um link exclusivo para o pedido e consulta o servidor a cada 5 segundos. A central administrativa mostra os itens abaixo de cada pedido, o estado da comanda e a próxima etapa. Pedidos liberados entram automaticamente na fila da cozinha; o preparo, a saída para entrega e a conclusão são marcados pela equipe no painel ou na estação Windows. Essas mudanças aparecem no acompanhamento do cliente. No ambiente local, o link só funciona no mesmo computador. Para consulta pelo celular fora dele, será necessário hospedar o site com HTTPS e conectar a estação local ao serviço público.

## Pagamentos

Sem InfiniteTag, o checkout oferece **InfinitePay · simular pagamento**: o cliente vê uma página marcada como simulação, confirma sem cobrança real, e somente então o pedido é liberado para preparo e impressão. Pagamentos na entrega também estão disponíveis.

O conector para a InfinitePay real está no servidor e fica desativado até receber:

- `INFINITEPAY_HANDLE`: InfiniteTag sem `$`;
- `INFINITEPAY_API_KEY`: chave da API, mantida no servidor;
- `PUBLIC_BASE_URL`: URL pública em HTTPS para retorno e webhook.

Após configurar, teste a criação do link, o retorno e a verificação com uma conta InfinitePay real antes do uso comercial. O localhost sozinho não recebe webhooks públicos.

## Impressão e documentos

Todo pedido liberado gera uma tarefa persistente de impressão e arquivos de comanda em `data/receipts`. Há duas formas de operar a fila: **Conectar pelo site** em `/estacao-web`, usando o diálogo de impressão do navegador e confirmação manual da saída do papel; ou **Impressora Windows** pelo aplicativo opcional. O padrão local é **Impressora Windows**: sem impressora selecionada, a comanda fica **Aguardando impressora**, sem consumir tentativas. A fila volta a processá-la automaticamente quando uma impressora instalada e disponível for selecionada. Se o Windows informar que a impressora está offline, a comanda continua pendente. Falhas durante o envio são tentadas até três vezes e depois ficam visíveis para revisão e reimpressão manual. A opção **Simulação** existe apenas para testes explícitos.

Em **Impressão**, selecione a impressora térmica, escolha o papel de **80 ou 58 mm** e clique em **Ver exemplo da comanda**. A prévia e a impressão térmica usam a logo enviada, número do pedido em destaque, dados do cliente, itens, adicionais, observações e total. Para ver uma comanda de pedido registrado, abra **Pedidos → Comanda** ou selecione o pedido no aplicativo Windows. Impressoras virtuais como Fax, Print to PDF e OneNote não liberam a fila da cozinha. Se fechar durante o envio, a tarefa fica sinalizada para revisão, pois o Windows pode já tê-la recebido. O estado **Enviado** significa que o Windows aceitou o trabalho; a confirmação de saída do papel depende da impressora. Teste largura, acentos, corte e detecção de desconexão no modelo físico antes do uso comercial.

A comanda é **não fiscal**. O painel explica os pré-requisitos de NFC-e, mas esta demonstração **não emite nota fiscal com validade legal**. A emissão real exige dados da empresa, credenciamento, certificado, configuração tributária e provedor fiscal.

## Dados e fontes

O banco fica em `data/yume.sqlite`; produtos, cupons, configurações, feriados cadastrados, pedidos e fila persistem entre reinícios. As sete fotos regionais vieram dos arquivos enviados. Para os pratos com uma foto original, a galeria mostra também um detalhe ampliado da mesma imagem. As imagens japonesas de demonstração estão em `public/assets`. GSAP está incluído em `public/gsap.min.js` para as animações.
