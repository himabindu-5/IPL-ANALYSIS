import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { fetchQualityReport } from '../services/api';
import type { QualityReportResponse } from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';

export const QualityReportPage: React.FC = () => {
  const [report, setReport] = useState<QualityReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchQualityReport();
      setReport(res);
    } catch (err: any) {
      setError(err.message || 'Failed to fetch data quality report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadReport();
  }, []);

  if (loading) return <LoadingSpinner message="Running empirical data quality audit..." />;
  if (error || !report) return <ErrorMessage message={error || 'Failed to load report'} onRetry={loadReport} />;

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="brave-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-500" />
            Dataset Integrity & Audit Report
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Empirical runtime validation across all 7 database tables and 295,732 ball-by-ball delivery logs
          </p>
        </div>

        <div className="flex items-center space-x-2">
          <span className="px-3 py-1 rounded-xl text-xs font-extrabold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            {report.passed_checks} / {report.total_checks} Checks Passed
          </span>
          {report.warning_checks > 0 && (
            <span className="px-3 py-1 rounded-xl text-xs font-extrabold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
              {report.warning_checks} Warnings
            </span>
          )}
          {report.failed_checks > 0 && (
            <span className="px-3 py-1 rounded-xl text-xs font-extrabold bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
              {report.failed_checks} Failed
            </span>
          )}
        </div>
      </div>

      {/* Audit Checks Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {report.checks.map((check) => {
          const isPassed = check.status === 'passed';
          const isWarning = check.status === 'warning';

          return (
            <div key={check.id} className="brave-card p-5 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">{check.title}</span>
                  {isPassed ? (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Passed</span>
                    </span>
                  ) : isWarning ? (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                      <AlertTriangle className="w-3 h-3" />
                      <span>Warning</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                      <XCircle className="w-3 h-3" />
                      <span>Failed</span>
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-3">{check.description}</p>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-white/[0.08] text-xs font-semibold text-slate-800 dark:text-slate-200">
                {check.details}
              </div>
            </div>
          );
        })}
      </div>

      {/* Known Data Issues Table */}
      {report.known_data_quality_issues && report.known_data_quality_issues.length > 0 && (
        <div className="brave-card overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-white/[0.08]">
            <h2 className="text-sm font-extrabold font-heading text-slate-900 dark:text-white uppercase tracking-wider">
              Documented Edge Cases & Registry Aliases
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 uppercase font-semibold">
                <tr>
                  {Object.keys(report.known_data_quality_issues[0]).map((key) => (
                    <th key={key} className="py-2.5 px-4">{key.replace(/_/g, ' ')}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-slate-600 dark:text-slate-300">
                {report.known_data_quality_issues.map((issue, idx) => (
                  <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    {Object.values(issue).map((val, cIdx) => (
                      <td key={cIdx} className="py-2.5 px-4 font-medium">{val}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
