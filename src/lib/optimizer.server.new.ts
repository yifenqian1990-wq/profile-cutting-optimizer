import GLPK from 'glpk.js/node';
import { optimizeCuttingFFD, OptimizationSummary, DemandItem, StockItem, FixedLengthPlan, Settings, ModelColorSummary, CuttingPattern, ProgressCallback } from './optimizer.server.ts';

let glpkInstance: any = null;
async function getGLPK() {
  if (!glpkInstance) {
    glpkInstance = await GLPK();
  }
  return glpkInstance;
}

export async function optimizeCuttingMIP(
  demands: DemandItem[],
  stocks: StockItem[],
  fixedPlans: Record<string, FixedLengthPlan>,
  settings: Settings,
  onProgress?: ProgressCallback
): Promise<OptimizationSummary> {
  const glpk = await getGLPK();
  const { kerf, trim: globalTrim } = settings;
  const summaries: ModelColorSummary[] = [];
  const unfulfilled: DemandItem[] = [];

  const groups = new Map<string, { d: DemandItem[]; s: StockItem[]; f: FixedLengthPlan | null }>();
  demands.forEach((d) => {
    const key = `${d.model}|${d.color}`;
    if (!groups.has(key)) groups.set(key, { d: [], s: [], f: fixedPlans[d.model] || null });
    groups.get(key)!.d.push({ ...d });
  });
  if (settings.prioritizeStock) {
    stocks.forEach((s) => {
      const key = `${s.model}|${s.color}`;
      if (groups.has(key)) groups.get(key)!.s.push({ ...s });
    });
  }

  const groupKeys = Array.from(groups.keys());
  for (let gIdx = 0; gIdx < groupKeys.length; gIdx++) {
    const key = groupKeys[gIdx];
    const group = groups.get(key)!;
    
    await new Promise(resolve => setTimeout(resolve, 0));
    if (onProgress) {
      onProgress(10 + Math.round((gIdx / groupKeys.length) * 80));
    }

    const [model, color] = key.split("|");
    const itemTrim = group.f?.trim ?? globalTrim;
    
    // Aggregate unique demands
    const demandMap = new Map<number, { qty: number; ids: string[]; remarks: string[] }>();
    group.d.forEach(d => {
      const existing = demandMap.get(d.length);
      if (existing) {
        existing.qty += d.quantity;
        existing.ids.push(d.id);
        existing.remarks.push(d.remarks);
      }
      else demandMap.set(d.length, { qty: d.quantity, ids: [d.id], remarks: [d.remarks] });
    });
    const uniqueDemands = Array.from(demandMap.entries()).map(([len, data]) => ({ length: len, ...data }));
    
    const binTypes: { length: number; quantity: number; isFixed: boolean; id: string; cost: number; name: string; trim: number }[] = [];
    
    const stockGroups = new Map<number, { qty: number, ids: string[] }>();
    group.s.forEach(s => {
      const existing = stockGroups.get(s.length) || { qty: 0, ids: [] };
      existing.qty += s.quantity;
      existing.ids.push(s.id);
      stockGroups.set(s.length, existing);
    });
    
    stockGroups.forEach((data, len) => {
      // Increase cost for stocks based on length to prioritize shorter stocks occasionally, but overall very low cost right now
      const cost = settings.prioritizeStock ? len / 100000 : len;
      binTypes.push({ length: len, quantity: data.qty, isFixed: false, id: data.ids[0], cost, name: `库存(${len}mm)`, trim: globalTrim });
    });

    let fixedLengths = (group.f?.lengths || []).filter(len => len > 0);
    fixedLengths.forEach(len => {
      binTypes.push({ length: len, quantity: 999999, isFixed: true, id: `fixed-${len}`, cost: len, name: `定尺规格(${len}mm)`, trim: itemTrim });
    });

    const M = uniqueDemands.length;
    
    interface Pattern {
      counts: number[];
      binIdx: number;
    }
    const patterns: Pattern[] = [];

    // 1. Initial Patterns: floor divisions
    for (let i = 0; i < M; i++) {
       for (let k = 0; k < binTypes.length; k++) {
          const bin = binTypes[k];
          const effCap = bin.length - bin.trim * 2 + kerf;
          if (uniqueDemands[i].length + kerf <= effCap) {
             const counts = new Array(M).fill(0);
             counts[i] = Math.floor(effCap / (uniqueDemands[i].length + kerf));
             if (counts[i] > 0) patterns.push({ counts, binIdx: k });
          }
       }
    }

    if (patterns.length === 0) {
       uniqueDemands.forEach((d) => {
          for (let i = 0; i < d.qty; i++) {
             unfulfilled.push({ id: d.ids[i], length: d.length, quantity: 1, model, color, remarks: d.remarks[i] });
          }
       });
       continue;
    }

    // 2. Column Generation Loop
    let cgIter = 0;
    while (cgIter < 50) {
      cgIter++;
      const lpRelax = {
        name: 'MasterRelaxed',
        objective: { direction: glpk.GLP_MIN, name: 'cost', vars: [] },
        subjectTo: [] as any[], undefined,
        generals: [] as any[], binaries: [] as any[]
      };

      for (let j = 0; j < patterns.length; j++) {
        lpRelax.objective.vars.push({ name: `y_${j}`, coef: binTypes[patterns[j].binIdx].cost });
      }

      for (let i = 0; i < M; i++) {
        const vars = [];
        for (let j = 0; j < patterns.length; j++) {
          if (patterns[j].counts[i] > 0) vars.push({ name: `y_${j}`, coef: patterns[j].counts[i] });
        }
        lpRelax.subjectTo.push({ name: `dem_${i}`, vars, bnds: { type: glpk.GLP_LO, lb: uniqueDemands[i].qty, ub: 0 } });
      }

      for (let k = 0; k < binTypes.length; k++) {
        if (!binTypes[k].isFixed) {
          const vars = [];
          for (let j = 0; j < patterns.length; j++) {
            if (patterns[j].binIdx === k) vars.push({ name: `y_${j}`, coef: 1 });
          }
          lpRelax.subjectTo.push({ name: `stock_${k}`, vars, bnds: { type: glpk.GLP_UP, lb: 0, ub: binTypes[k].quantity } });
        }
      }

      const resRelax = await glpk.solve(lpRelax, { msglev: glpk.GLP_MSG_OFF });
      if (resRelax.result.status !== glpk.GLP_OPT && resRelax.result.status !== glpk.GLP_FEAS) break;

      let added = false;
      const pi = new Array(M).fill(0);
      for (let i = 0; i < M; i++) pi[i] = resRelax.result.dual[`dem_${i}`] || 0;
      const mu = new Array(binTypes.length).fill(0);
      for (let k = 0; k < binTypes.length; k++) {
        if (!binTypes[k].isFixed) {
          mu[k] = resRelax.result.dual[`stock_${k}`] || 0;
        }
      }

      for (let k = 0; k < binTypes.length; k++) {
        const bin = binTypes[k];
        const effCap = Math.round((bin.length - bin.trim * 2 + kerf) * 10);
        
        const items = uniqueDemands.map((d, i) => ({
          i,
          weight: Math.round((d.length + kerf) * 10),
          value: pi[i]
        })).filter(it => it.weight <= effCap);

        items.sort((a, b) => b.value / b.weight - a.value / a.weight);

        let bestVal = -1;
        let bestCounts = new Array(M).fill(0);

        const search = (itemIdx: number, currentWeight: number, currentVal: number, counts: number[]) => {
          if (itemIdx === items.length) {
            if (currentVal > bestVal) { bestVal = currentVal; bestCounts = [...counts]; }
            return;
          }
          const item = items[itemIdx];
          let bound = currentVal;
          let remainingW = effCap - currentWeight;
          for (let j = itemIdx; j < items.length; j++) {
            const it = items[j];
            if (it.weight <= remainingW) {
              const take = Math.floor(remainingW / it.weight);
              bound += take * it.value;
              remainingW -= take * it.weight;
            }
            if (remainingW > 0) {
              bound += (remainingW / it.weight) * it.value;
              remainingW = 0;
              break;
            }
          }
          if (bound <= bestVal + 1e-6) return;

          const maxCount = Math.floor((effCap - currentWeight) / item.weight);
          for (let count = maxCount; count >= 0; count--) {
            if (count > 0) {
                const nextCounts = [...counts];
                nextCounts[item.i] = count;
                search(itemIdx + 1, currentWeight + count * item.weight, currentVal + count * item.value, nextCounts);
            } else {
                search(itemIdx + 1, currentWeight, currentVal, counts);
            }
          }
        };

        if (items.length > 0) {
           search(0, 0, 0, new Array(M).fill(0));
        }

        const reducedCost = bin.cost - bestVal - mu[k];
        if (reducedCost < -1e-4) {
          const exists = patterns.some(p => p.binIdx === k && p.counts.every((c, idx) => c === bestCounts[idx]));
          if (!exists) {
            patterns.push({ counts: bestCounts, binIdx: k });
            added = true;
          }
        }
      }

      if (cgIter % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0));
      if (!added) break;
    }

    // 3. Solve Integer LP
    const lpInt = {
        name: 'MasterInteger',
        objective: { direction: glpk.GLP_MIN, name: 'cost', vars: [] },
        subjectTo: [] as any[], undefined,
        generals: [] as any[], binaries: [] as any[]
    };

    for (let j = 0; j < patterns.length; j++) {
      lpInt.objective.vars.push({ name: `y_${j}`, coef: binTypes[patterns[j].binIdx].cost });
      lpInt.generals.push(`y_${j}`);
    }

    for (let i = 0; i < M; i++) {
      const vars = [];
      for (let j = 0; j < patterns.length; j++) {
        if (patterns[j].counts[i] > 0) vars.push({ name: `y_${j}`, coef: patterns[j].counts[i] });
      }
      lpInt.subjectTo.push({ name: `dem_${i}`, vars, bnds: { type: glpk.GLP_LO, lb: uniqueDemands[i].qty, ub: 0 } });
    }

    for (let k = 0; k < binTypes.length; k++) {
      if (!binTypes[k].isFixed) {
        const vars = [];
        for (let j = 0; j < patterns.length; j++) {
          if (patterns[j].binIdx === k) vars.push({ name: `y_${j}`, coef: 1 });
        }
        lpInt.subjectTo.push({ name: `stock_${k}`, vars, bnds: { type: glpk.GLP_UP, lb: 0, ub: binTypes[k].quantity } });
      }
    }

    const resInt = await glpk.solve(lpInt, { msglev: glpk.GLP_MSG_OFF, presol: true });
    
    let success = false;
    if (resInt.result.status === glpk.GLP_OPT || resInt.result.status === glpk.GLP_FEAS) {
       success = true;
       const groupPatterns: CuttingPattern[] = [];
       const overProduced = new Array(M).fill(0);
       for(let i=0; i<M; i++) overProduced[i] = -uniqueDemands[i].qty;

       Object.entries(resInt.result.vars).forEach(([varName, val]) => {
         const count = Math.round(val as any);
         if (count > 0 && varName.startsWith('y_')) {
           const j = parseInt(varName.substring(2));
           const pat = patterns[j];
           const bin = binTypes[pat.binIdx];
           
           const dCuts: any[] = [];
           let totalLength = 0;
           for (let i = 0; i < M; i++) {
             if (pat.counts[i] > 0) {
                overProduced[i] += pat.counts[i] * count;
                totalLength += pat.counts[i] * uniqueDemands[i].length;
             }
           }
           
           const numPieces = pat.counts.reduce((a, b) => a + b, 0);
           const waste = bin.length - totalLength - bin.trim * 2 - (numPieces > 1 ? (numPieces - 1) * kerf : 0);
           
           for (let i = 0; i < M; i++) {
             if (pat.counts[i] > 0) {
               dCuts.push({ length: uniqueDemands[i].length, count: pat.counts[i], demandId: uniqueDemands[i].ids[0], remarks: uniqueDemands[i].remarks[0] });
             }
           }
           
           groupPatterns.push({
             count,
             originalLength: bin.length,
             cuts: dCuts,
             waste: Math.max(0, waste),
             efficiency: (totalLength / bin.length) * 100,
             isFixed: bin.isFixed
           });
         }
       });

       const patternsByGroup = new Map<string, CuttingPattern[]>();
       groupPatterns.forEach(p => {
         const gKey = `${p.originalLength}|${p.isFixed}`;
         const existing = patternsByGroup.get(gKey) || [];
         existing.push(p);
         patternsByGroup.set(gKey, existing);
       });

       const demandCounts = new Map<number, number>();
       group.d.forEach(d => demandCounts.set(d.length, (demandCounts.get(d.length) || 0) + d.quantity));
       const demandSummary = Array.from(demandCounts.entries()).sort((a, b) => b[0] - a[0]).map(([len, qty]) => `${len}x${qty}`).join(' ; ');

       patternsByGroup.forEach((groupPatternsForLen, gKey) => {
         const [lenStr, isFixedStr] = gKey.split('|');
         const len = parseFloat(lenStr);
         const isFixed = isFixedStr === 'true';

         const totalQuantity = groupPatternsForLen.reduce((sum, p) => sum + p.count, 0);
         const totalWasteInGroup = groupPatternsForLen.reduce((sum, p) => sum + p.waste * p.count, 0);
         const totalOriginalInGroup = groupPatternsForLen.reduce((sum, p) => sum + p.originalLength * p.count, 0);
         const totalCutInGroup = groupPatternsForLen.reduce((sum, p) => sum + p.cuts.reduce((s, c) => s + c.length * c.count, 0) * p.count, 0);

         summaries.push({ 
           model, 
           color, 
           totalQuantity, 
           originalLength: (len / 1000).toFixed(2) + (isFixed ? ' (定尺)' : ' (库存)'), 
           totalWaste: totalWasteInGroup, 
           efficiency: (totalCutInGroup / totalOriginalInGroup) * 100, 
           patterns: groupPatternsForLen, 
           demandSummary 
         });
       });
       
       for (let i = 0; i < M; i++) {
         if (overProduced[i] < 0) {
           const qty = -overProduced[i];
           unfulfilled.push({ id: uniqueDemands[i].ids[0], length: uniqueDemands[i].length, quantity: qty, model, color, remarks: uniqueDemands[i].remarks[0] });
         }
       }
    }
    
    if (!success) {
      const fallback = await optimizeCuttingFFD(group.d, group.s, group.f ? { [model]: group.f } : {}, settings);
      summaries.push(...fallback.summaries);
      unfulfilled.push(...fallback.unfulfilled);
    }
  }

  summaries.sort((a, b) => {
    if (a.model !== b.model) return a.model.localeCompare(b.model);
    if (a.color !== b.color) return a.color.localeCompare(b.color);
    return parseFloat(b.originalLength as string) - parseFloat(a.originalLength as string);
  });

  const totalStockUsed = summaries.reduce((sum, s) => sum + s.patterns.reduce((pSum, p) => pSum + p.originalLength * p.count, 0), 0);
  const totalDemandFulfilled = summaries.reduce((sum, s) => sum + s.patterns.reduce((pSum, p) => pSum + p.cuts.reduce((cSum, c) => cSum + c.length * c.count, 0) * p.count, 0), 0);
  const totalWaste = summaries.reduce((sum, s) => sum + s.totalWaste, 0);
  const averageEfficiency = totalStockUsed > 0 ? (totalDemandFulfilled / totalStockUsed) * 100 : 0;
  return { totalStockUsed, totalDemandFulfilled, totalWaste, averageEfficiency, summaries, unfulfilled };
}
