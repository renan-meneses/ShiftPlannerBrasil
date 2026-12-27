import { Injectable } from '@angular/core';
import { LegalRuleSet, RuleVersion } from '../../domain/models/domain.models';
import { LEGAL_RULE_SET } from '../../domain/policies/legal-rules';
import { resolveRegimeByDate, REGIME_PHASES, RegimePhase } from '../../domain/rules/regime-resolver';

@Injectable({ providedIn: 'root' })
export class LegalRulesService {
  readonly ruleSet: LegalRuleSet = LEGAL_RULE_SET;
  readonly phases: RegimePhase[] = REGIME_PHASES;

  rulesForDate(isoDate: string): RuleVersion[] {
    return LEGAL_RULE_SET.rules.filter(
      (r) => isoDate >= r.effectiveFrom && (r.effectiveTo === null || isoDate <= r.effectiveTo),
    );
  }

  regimeForDate(isoDate: string): RegimePhase {
    return resolveRegimeByDate(isoDate);
  }

  ruleById(id: string): RuleVersion | undefined {
    return LEGAL_RULE_SET.rules.find((r) => r.id === id);
  }
}
