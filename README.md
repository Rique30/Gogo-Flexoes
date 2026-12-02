# Sombras do Destino

Aplicativo web em português para treinar no mundo de **Sombras do Destino**: registre exercícios, corridas, treinos de academia e hábitos, e forme os seis anéis do seu núcleo de mana.

## Abas

- **Início:** emblema do anel atual, nível (até 100), XP, atributos (Força, Resistência e Disciplina), resumo do dia e meta de 4 dias de treino por semana.
- **Missões:** metas diárias de flexões, abdominais e prancha (a corrida fica como treino), hábitos com dias escolhidos (crie em Missões ou Ajustes) e registro de atividades.
- **Academia:** exercícios por grupo muscular, séries, repetições e carga, recordes, gráfico da semana, quantas vezes cada exercício foi feito na semana e fichas de treino com dias da semana (dá para ver a ficha de outro dia e fazê-la hoje) e plano de corrida de 5 km na sexta e no sábado.
- **Jornada:** jornada de 66 dias (cada quadradinho mostra a data; o dia fica completo com uma ficha da Academia terminada ou com todas as missões; hábitos não contam) com sequência de dias seguidos e Modo Difícil (30 flexões, 50 abdominais e 2 min de prancha, bônus em dobro, dias perdidos tiram XP e 2 dias perdidos seguidos recomeçam a jornada).
- **Anéis:** do 1º Anel (Bronze, Despertar) ao 6º Anel (Diamante, Ápice Convencional), com Graus 1 a 3, Mestre e Soberano.
- **Poderes:** caminhos (classes) com bônus de XP, habilidades que se ativam por nível e títulos conquistados por marcos, até Ascendente.
- **Histórico** e **Ajustes:** registros agrupados por dia, exercícios e hábitos próprios e backup em JSON.

## Como usar

Abra `index.html` no navegador ou publique o arquivo na raiz do GitHub Pages. É um arquivo único, sem dependências além das fontes do Google Fonts.

Os dados ficam no armazenamento local do navegador. Registros antigos do Rank Ativo e do Gogo Flex na mesma origem continuam aparecendo.

## Conta e banco de dados (Vercel + Postgres)

No Vercel o app pede login (nome e senha). As funções `api/auth.js` (criar conta, entrar, sair) e `api/estado.js` (ler e salvar os dados) usam o Postgres ligado ao projeto (Supabase ou Neon) pela variável `POSTGRES_URL` ou `DATABASE_URL`. As senhas são guardadas com scrypt e sal; cada login cria uma sessão com token aleatório, guardado no banco só como hash. Ao criar a conta, tudo o que já estava no aparelho vai para ela.

No Histórico, cada registro tem um botão × para apagar (toque duas vezes) e a barra **Desfazer** devolve o registro.

## Fotos dos exercícios

As fotos em `exercises/` vêm do [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) (domínio público, Unlicense). Cada exercício das fichas, dos cartões da academia e das missões tem uma miniatura; ao tocar, abre o movimento animado (início e fim) e um link para vídeos no YouTube.

## Calorias e Apple Saúde

Ao terminar uma ficha, o app pergunta as calorias gastas. Em Ajustes → Sua conta → Apple Saúde / Fitness, o botão "Gerar código de envio" cria um código pessoal para um Atalho do iPhone, que lê a Energia Ativa do dia no app Saúde e faz `POST /api/calorias` com o cabeçalho `x-key` e o corpo `{ "kcal": número, "date": "yyyy-MM-dd" }`. Um envio por dia: enviar de novo no mesmo dia troca o valor. Quando o Apple Saúde está ligado, o total dele substitui o que foi digitado naquele dia.
