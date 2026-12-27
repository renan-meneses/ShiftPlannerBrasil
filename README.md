<p align="center">
  <img src="public/logo.svg" alt="Logo do Shift Planner Brasil" width="112" height="112">
</p>

<h1 align="center">Shift Planner Brasil</h1>

<p align="center">
  Geração, validação e comparação de escalas de trabalho na transição do regime 6x1 para o 5x2.
</p>

![Dashboard com indicadores e gráficos do mês](docs/screenshots/dashboard.png)

O Shift Planner Brasil monta a escala mensal de uma equipe, aponta conflitos com um catálogo versionado de regras trabalhistas e compara o mesmo quadro de funcionários em regimes diferentes. Tudo roda no navegador: não há backend nem login, e os dados ficam no LocalStorage.

> [!IMPORTANT]
> Esta é uma ferramenta de planejamento, não um parecer jurídico. Confira sempre a legislação, as normas da categoria e a convenção ou o acordo coletivo aplicável.

## Funcionalidades

| Tela | O que faz |
| --- | --- |
| **Dashboard** | Indicadores do mês, cobertura diária, distribuição de folgas e horas por regime |
| **Funcionários** | Cadastro, importação por CSV, folgas preferenciais, férias e afastamentos |
| **Turnos** | Horários, intervalos, dias de funcionamento e turnos que atravessam a meia-noite |
| **Gerador de Escalas** | Geração automática, edição e troca de células, bloqueio, desfazer/refazer e lista de conflitos com sugestões |
| **Comparativo de Regimes** | 6x1, 5x2 (42h), 5x2 (40h) e 12x36 lado a lado, com a mesma equipe e demanda |
| **Dimensionamento** | Estimativa de profissionais necessários, déficit e excedente |
| **Histórico** | Escalas salvas, que também alimentam a validação entre meses |
| **Regras Trabalhistas** | Catálogo de regras com vigência, severidade, referência e fontes |
| **Configurações** | Tema, densidade, backup e restauração em JSON, exclusão dos dados |

As escalas podem ser exportadas em CSV, XLSX e relatório de conformidade, ou impressas em PDF pelo navegador.

![Grade de escala com edição por célula](docs/screenshots/escalas.png)

## Regimes e vigência

Fases configuradas na aplicação:

| Fase | Vigência | Limite semanal | Folgas semanais |
| --- | --- | --- | --- |
| 6x1 | até 15/12/2026 | 44h | 1 |
| 5x2 (transição) | 16/12/2026 a 15/12/2027 | 42h | 2 |
| 5x2 (definitivo) | a partir de 16/12/2027 | 40h | 2 |

O regime 12x36 e o personalizado também estão disponíveis. As fases ficam em [`regime-resolver.ts`](src/app/domain/rules/regime-resolver.ts); as regras, fontes e limitações conhecidas, em [`legal-rules.ts`](src/app/domain/policies/legal-rules.ts).

## Como executar

Requisitos: Node.js `^22.22.3`, `^24.15.0` ou `>=26` e npm.

```bash
npm install
npm start
```

Acesse <http://localhost:4200>. O primeiro acesso já traz uma equipe fictícia. Na primeira escala, várias regras aparecem como pendentes porque ainda não há histórico de meses anteriores.

## Como testar com a equipe de demonstração

1. No **Dashboard**, clique em **Gerar escala do mês** e depois em **Abrir grade**.
2. Confira a cobertura e a lista de ocorrências. Uma pendência indica que faltam informações para concluir a verificação, mesmo quando há zero violações.
3. Para simular outra configuração sem substituir a escala vigente, escolha o cenário **Comparativo**, ajuste o setor e o regime e clique em **Gerar / Regerar**.
4. Em **Histórico**, use **Abrir no gerador** para recuperar a grade e a configuração salvas.

O aplicativo guarda uma escala por mês e tipo de cenário. Gerar novamente substitui a escala daquela combinação. Os cenários comparativos ficam fora do histórico usado para validar os meses seguintes.

## Importação de funcionários

Use um CSV em UTF-8, separado por ponto e vírgula ou vírgula. Só a coluna `nome` é obrigatória:

```csv
nome;sexo;cargo;departamento;regime;carga horária;turno
Maria Souza;F;Vendedora;Varejo;5x2-42;2520;manha
```

- `sexo`: `F`, `M` ou `N` (não informado)
- `regime`: `6x1`, `5x2-42`, `5x2-40`, `12x36` ou `personalizado`
- `carga horária`: minutos por semana (42h = `2520`)
- `turno`: identificador do turno, como `comercial`, `manha`, `tarde` ou `noite`

## Scripts

| Comando | Descrição |
| --- | --- |
| `npm start` | Servidor de desenvolvimento |
| `npm run build` | Build de produção em `dist/` |
| `npm test` | Testes unitários com Vitest |
| `npm run test:coverage` | Testes com cobertura e limites mínimos |
| `npm run e2e` | Testes de ponta a ponta com Playwright, em desktop e mobile |
| `npm run lint` | Análise estática com ESLint |
| `npm run typecheck` | Verificação de tipos |

Antes do primeiro `npm run e2e`, instale o navegador com `npx playwright install chromium`.

## Arquitetura

Angular 22 com componentes standalone e signals, TypeScript, Tailwind CSS 4, Chart.js e SheetJS.

```text
src/app/
├── core/       estado, persistência, serviços e layout
├── domain/     regras, validador, gerador e cálculos, sem dependência do Angular
├── features/   uma pasta por tela
├── shared/     componentes e utilitários comuns
└── testing/    dados de apoio aos testes
e2e/            testes Playwright
```

Os testes de domínio exercitam as regras e o gerador sem carregar a interface.

## Privacidade

Os dados existem apenas no navegador em que foram cadastrados e não são sincronizados. Limpar os dados do site apaga tudo, portanto exporte um backup em **Configurações** com frequência. Não cadastre CPF, salário ou dados sensíveis.

## Deploy

O [`vercel.json`](vercel.json) já define o build, o diretório de saída e o redirecionamento das rotas para publicação na Vercel.
