'use client';

import { formatDate, type BodyComposition, type Progress } from '@/lib/api';
import { WeightChart } from './WeightChart';

interface WeightPoint { date: string; kg: number }

export function ProgressReport({ progress, weightPoints, bodyComposition }: { progress: Progress; weightPoints: WeightPoint[]; bodyComposition: BodyComposition | null }) {
  const bodyFatWidth = bodyComposition ? Math.min(100, Math.max(0, bodyComposition.bodyFatPct)) : 0;

  return (
    <section className="card progress-report" aria-labelledby="progress-report-title">
      <div className="progress-report-header">
        <div><div className="eyebrow">Acompanhamento</div><h2 id="progress-report-title">Relatório de progresso</h2><p className="subtitle">Evolução registrada a partir de check-ins, medidas antropométricas e Pollock 7.</p></div>
        <div className="report-period"><span className="muted small">Últimos 30 dias</span><strong>{progress.checkinCount} check-ins</strong></div>
      </div>
      <div className="grid grid-2 progress-report-grid">
        <div className="report-panel">
          <div className="report-panel-heading"><div><h3>Evolução do peso</h3><span className="muted small">Peso corporal ao longo do tempo</span></div>{progress.weightChangeKg !== null && <span className={progress.weightChangeKg <= 0 ? 'badge badge-ok' : 'badge badge-warn'}>{progress.weightChangeKg > 0 ? '+' : ''}{progress.weightChangeKg} kg</span>}</div>
          <WeightChart points={weightPoints} />
        </div>
        <div className="report-panel composition-panel">
          <div className="report-panel-heading"><div><h3>Composição corporal</h3><span className="muted small">Última avaliação disponível</span></div></div>
          {bodyComposition ? <>
            <div className="composition-kpis">
              <div><span className="stat-label">Peso corporal</span><strong>{bodyComposition.weightKg.toFixed(2)} kg</strong></div>
              <div><span className="stat-label">Massa gorda</span><strong>{bodyComposition.fatMassKg.toFixed(2)} kg</strong></div>
              <div><span className="stat-label">Massa livre de gordura</span><strong>{bodyComposition.fatFreeMassKg.toFixed(2)} kg</strong></div>
              <div><span className="stat-label">Gordura corporal</span><strong>{bodyComposition.bodyFatPct.toFixed(1)}%</strong></div>
            </div>
            <div className="composition-bar-wrap"><div className="composition-bar" role="img" aria-label={`${bodyComposition.bodyFatPct}% de massa gorda e ${(100 - bodyComposition.bodyFatPct).toFixed(1)}% de massa livre de gordura`}><span className="composition-fat" style={{ width: `${bodyFatWidth}%` }} /><span className="composition-lean" style={{ width: `${100 - bodyFatWidth}%` }} /></div><div className="composition-legend"><span><i className="legend-dot composition-fat" /> Massa gorda</span><span><i className="legend-dot composition-lean" /> Massa livre de gordura</span></div></div>
            <p className="small muted composition-note">Avaliação em {formatDate(bodyComposition.measuredAt)} · soma das 7 dobras: {bodyComposition.sum7Mm} mm.</p>
          </> : <div className="empty small">Para calcular a composição corporal, registre peso na mesma avaliação do Pollock 7.</div>}
        </div>
      </div>
    </section>
  );
}
