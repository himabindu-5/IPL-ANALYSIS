import React from 'react';

export const LoadingSpinner: React.FC<{ message?: string }> = ({ message = 'Loading dataset...' }) => {
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center justify-center py-14 px-4">
      <div className="w-10 h-10 border-4 border-slate-300 dark:border-slate-700 border-t-[#FB542B] rounded-full animate-spin" />
      <p className="mt-4 text-sm font-medium text-slate-500 dark:text-slate-400">{message}</p>
    </div>
  );
};
