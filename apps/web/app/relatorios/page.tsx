'use client';

import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { api } from '@/lib/api';

interface StudentReport { studentId: string; studentName: string | null; checkinCount: number; workoutCount: number; adherenceRatePct: number | null; weightChangeKg: number | null }

export default function ReportsPage() {
  const [report, setReport] = useState<{ period: { from: string; to: string }; students: StudentReport[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<typeof report>('/reports/advanced').then(setReport).catch((err) => setError(err.message)); }, []);

  return <Shell>
    <div className="page-header"><div><h1>Relatórios avançados</h1><p className="subtitle">Adesão e evolução da carteira nos últimos 30 dias.</p></div></div>
    {error && <div className="alert alert-error" role="alert">{error}</div>}
    {!report && !error && <div className="empty">Gerando relatório…</div>}
    {report && <section className="card"><div className="page-header" style={{ marginBottom: 12 }}><h2>Resumo por aluno</h2><span className="muted small">{new Date(report.period.from).toLocaleDateString('pt-BR')} a {new Date(report.period.to).toLocaleDateString('pt-BR')}</span></div>
      {report.students.length === 0 ? <div className="empty">Nenhum aluno encontrado.</div> : <div className="table-wrap"><table><thead><tr><th>Aluno</th><th className="num">Check-ins</th><th className="num">Treinos</th><th className="num">Adesão</th><th className="num">Variação de peso</th></tr></thead><tbody>
        {report.students.map((student) => <tr key={student.studentId}><td>{student.studentName ?? 'Sem nome'}</td><td className="num">{student.checkinCount}</td><td className="num">{student.workoutCount}</td><td className="num">{student.adherenceRatePct === null ? '—' : `${student.adherenceRatePct}%`}</td><td className="num">{student.weightChangeKg === null ? '—' : `${student.weightChangeKg > 0 ? '+' : ''}${student.weightChangeKg.toFixed(2)} kg`}</td></tr>)}
      </tbody></table></div>}
    </section>}
  </Shell>;
}
