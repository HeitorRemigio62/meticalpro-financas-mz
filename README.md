# MeticalPro — Gestão Financeira Pessoal (MT)

Aplicação web responsiva e PWA instalável de gestão financeira pessoal em **Português de Moçambique (`pt-MZ`)** e **Meticais (`MT`)**, construída com React, TypeScript, Tailwind CSS e Supabase (PostgreSQL + Auth + Row Level Security).

## Funcionalidades Principais

- **Início (Painel Financeiro)**: Saldo total disponível, saldo real, valores reservados, entradas e despesas do período, dízimo pendente, gráfico comparativo e filtros de período.
- **Carteiras e Contas**: Dinheiro físico, M-Pesa, e-Mola, BCI, BIM, FNB e Moza Banco (com possibilidade de adicionar novas contas), cálculo contabilístico exacto entre saldo real e saldo disponível.
- **Movimentações & Registo Rápido (`+ Nova movimentação`)**: Entradas (com dízimo de 10% activado por predefinição), despesas (aviso não-bloqueante de saldo insuficiente), transferências atómicas com regras automáticas/manuais de taxas, sugestões rápidas de valores, introdução por voz e recorrentes com confirmação obrigatória.
- **Planeamento**: Módulo prioritário de **Dízimo** (reservas, pagamentos parciais/totais e reconciliação), **Poupanças e Objectivos** (reservas virtuais ligadas às contas reais), **Orçamentos Mensais** (alertas de 80%, 100% e excesso) e **Planeamento Mensal** (Previsto vs Real).
- **Relatórios & Exportação**: Gráficos Recharts com dados reais da base de dados e exportação em **PDF**, **Excel (XLSX)** e **CSV**.
- **Mais**: Notificações e lembretes configuráveis, perfil e segurança, tema claro/escuro/sistema, auditoria e cópias de segurança na nuvem com restauro mediante confirmação explícita.

## Configuração Local

```bash
cp .env.example .env
# Preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```

## Base de Dados (Supabase)

As migrações encontram-se em `supabase/migrations/`:
- `20261225000001_initial_schema.sql` — 18 tabelas com UUID, `NUMERIC(14,2)` e Row Level Security (RLS).
- `20261225000002_financial_views_and_rpcs.sql` — Vistas contabilísticas, inicialização automática de utilizadores e RPCs atómicas.

```bash
npx supabase db push
```
