export type RegimeTipo = '6x1' | '5x2-42' | '5x2-40' | '12x36' | 'personalizado';

export type ValidationSeverity = 'conforme' | 'atencao' | 'violacao' | 'pendente';

export type RuleCategory = 'legal' | 'contratual' | 'operacional' | 'coletiva';

export type CellCode = 'T' | 'F' | 'FD' | 'P' | 'FE' | 'AF' | 'A' | 'HE';

export type EmployeeStatus = 'ativo' | 'inativo';

export type Sexo = 'F' | 'M' | 'N';

export type SectorPreset =
  | 'ti-escritorio'
  | 'comercio-varejo'
  | 'shopping'
  | 'saude'
  | 'hotelaria'
  | 'bares-restaurantes'
  | 'industria'
  | 'seguranca'
  | 'transporte'
  | 'supermercados'
  | 'servicos-gerais'
  | 'personalizado';

export const REGIME_LABELS: Record<RegimeTipo, string> = {
  '6x1': '6x1 — 44h (histórico)',
  '5x2-42': '5x2 — 42h (transição)',
  '5x2-40': '5x2 — 40h (definitivo)',
  '12x36': '12x36 — Plantão',
  personalizado: 'Personalizado',
};

export const CELL_LABELS: Record<CellCode, string> = {
  T: 'Trabalho',
  F: 'Folga',
  FD: 'Folga dominical',
  P: 'Plantão',
  FE: 'Férias',
  AF: 'Afastamento',
  A: 'Ausência',
  HE: 'Hora extra',
};

export const SECTOR_LABELS: Record<SectorPreset, string> = {
  'ti-escritorio': 'TI e Escritório',
  'comercio-varejo': 'Comércio e Varejo',
  shopping: 'Shopping Centers',
  saude: 'Saúde',
  hotelaria: 'Hotelaria e Turismo',
  'bares-restaurantes': 'Bares e Restaurantes',
  industria: 'Indústria',
  seguranca: 'Segurança Privada',
  transporte: 'Transporte e Logística',
  supermercados: 'Supermercados',
  'servicos-gerais': 'Serviços Gerais',
  personalizado: 'Personalizado',
};
