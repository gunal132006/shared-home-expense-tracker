import { format } from 'date-fns';

function formatCurrencyPdf(value) {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  return `${num < 0 ? '-' : ''}Rs. ${formatted}`;
}

export function buildReportData({ month, year, expenses = [], settlement = {} }) {
  const monthLabel = format(new Date(year, month - 1, 1), 'MMMM yyyy');
  const fileMonthLabel = format(new Date(year, month - 1, 1), 'MMM_yyyy');
  const totalSharedExpense = Number(
    settlement.totalSharedExpense !== undefined
      ? settlement.totalSharedExpense
      : expenses.reduce((sum, e) => sum + parseFloat(e.amount || 0), 0)
  );
  const monthlyRent = Number(settlement.monthlyRent || 0);
  const shareCount = Number(settlement.shareCount || (settlement.balances ? settlement.balances.length : 1) || 1);
  const sharedPerPerson = Number(
    settlement.sharedPerPerson !== undefined ? settlement.sharedPerPerson : totalSharedExpense / shareCount
  );
  const rentPerPerson = Number(
    settlement.rentPerPerson !== undefined ? settlement.rentPerPerson : monthlyRent / shareCount
  );
  const balances = Array.isArray(settlement.balances) ? settlement.balances : [];
  const suggestions = Array.isArray(settlement.suggestions) ? settlement.suggestions : [];

  return {
    monthLabel,
    filename: `HomeSplit_Report_${fileMonthLabel}.pdf`,
    totalSharedExpense,
    monthlyRent,
    shareCount,
    sharedPerPerson,
    rentPerPerson,
    balances,
    suggestions,
    expenses: [...expenses].sort((a, b) => new Date(b.purchase_date) - new Date(a.purchase_date)),
  };
}

export async function exportMonthlyPdf({ month, year, expenses = [], settlement = {} }) {
  const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);

  const data = buildReportData({ month, year, expenses, settlement });
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Header Banner
  doc.setFillColor(0, 122, 255);
  doc.rect(0, 0, pageWidth, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.text('HomeSplit — Household Financial Report', margin, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Period: ${data.monthLabel}   |   Generated: ${format(new Date(), 'MMM d, yyyy h:mm a')}`, margin, 22);

  let cursorY = 38;

  // Financial Summary Table (Shared Expenses & Monthly Rent kept separate)
  doc.setTextColor(29, 29, 31);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('1. Monthly Financial Summary', margin, cursorY);
  cursorY += 3;

  autoTable(doc, {
    startY: cursorY,
    margin: { left: margin, right: margin },
    theme: 'grid',
    headStyles: { fillColor: [242, 242, 247], textColor: [29, 29, 31], fontStyle: 'bold', fontSize: 9 },
    bodyStyles: { fontSize: 9.5, textColor: [29, 29, 31] },
    head: [['Category', 'Total Amount', 'Active Split', 'Per Person Share']],
    body: [
      [
        'Shared Household Expenses',
        formatCurrencyPdf(data.totalSharedExpense),
        `${data.shareCount} members`,
        formatCurrencyPdf(data.sharedPerPerson),
      ],
      [
        'Monthly Rent (Fixed, Separate)',
        formatCurrencyPdf(data.monthlyRent),
        `${data.shareCount} members`,
        formatCurrencyPdf(data.rentPerPerson),
      ],
      [
        'Combined Household Total',
        formatCurrencyPdf(data.totalSharedExpense + data.monthlyRent),
        `${data.shareCount} members`,
        formatCurrencyPdf(data.sharedPerPerson + data.rentPerPerson),
      ],
    ],
  });

  cursorY = doc.lastAutoTable.finalY + 10;

  // Member Contributions & Balances
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('2. Member Contributions & Balances', margin, cursorY);
  cursorY += 3;

  if (data.balances.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(110, 110, 115);
    doc.text('No member balance data available for this month.', margin, cursorY + 6);
    cursorY += 12;
  } else {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: [0, 122, 255], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9, textColor: [29, 29, 31] },
      head: [['Member', 'Paid', 'Shared Share', 'Rent Share', 'Shared Balance', 'Status']],
      body: data.balances.map((b) => {
        const sharedBal = b.sharedBalance !== undefined ? b.sharedBalance : b.balance;
        const sharedShare = b.sharedShare !== undefined ? b.sharedShare : data.sharedPerPerson;
        const rentShare = b.rentShare !== undefined ? b.rentShare : data.rentPerPerson;
        return [
          b.member,
          formatCurrencyPdf(b.spent),
          formatCurrencyPdf(sharedShare),
          formatCurrencyPdf(rentShare),
          `${sharedBal > 0.01 ? '+' : ''}${formatCurrencyPdf(sharedBal)}`,
          b.status || (sharedBal > 0.01 ? 'Receive' : sharedBal < -0.01 ? 'Pay' : 'Settled'),
        ];
      }),
    });
    cursorY = doc.lastAutoTable.finalY + 10;
  }

  // Settlement Summary
  if (cursorY > 245) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setTextColor(29, 29, 31);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('3. Shared Expense Settlement Plan', margin, cursorY);
  cursorY += 3;

  if (data.suggestions.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(90, 90, 95);
    const msg =
      data.totalSharedExpense === 0
        ? 'No shared expenses recorded this month. Monthly rent is tracked separately above.'
        : 'No peer-to-peer reimbursements needed. Monthly rent is tracked separately above.';
    doc.text(msg, margin, cursorY + 6);
    cursorY += 14;
  } else {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin },
      theme: 'grid',
      headStyles: { fillColor: [52, 199, 89], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 9.5, textColor: [29, 29, 31] },
      head: [['From (Payer)', 'To (Receiver)', 'Amount']],
      body: data.suggestions.map((s) => [s.from, s.to, formatCurrencyPdf(s.amount)]),
    });
    cursorY = doc.lastAutoTable.finalY + 10;
  }

  // Detailed Expense History
  if (cursorY > 245) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setTextColor(29, 29, 31);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(`4. Detailed Expense History (${data.expenses.length} items)`, margin, cursorY);
  cursorY += 3;

  if (data.expenses.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(90, 90, 95);
    doc.text('No expenses recorded for this month.', margin, cursorY + 6);
  } else {
    autoTable(doc, {
      startY: cursorY,
      margin: { left: margin, right: margin, bottom: 18 },
      theme: 'striped',
      headStyles: { fillColor: [29, 29, 31], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 9 },
      bodyStyles: { fontSize: 8.5, textColor: [29, 29, 31] },
      columnStyles: {
        0: { cellWidth: 26 },
        1: { cellWidth: 52 },
        2: { cellWidth: 28 },
        3: { cellWidth: 46 },
        4: { cellWidth: 30, halign: 'right', fontStyle: 'bold' },
      },
      head: [['Date', 'Description', 'Paid By', 'Notes', 'Amount']],
      body: data.expenses.map((exp) => [
        format(new Date(exp.purchase_date), 'MMM d, yyyy'),
        exp.item_name || '',
        exp.member_name || '',
        exp.notes ? String(exp.notes).slice(0, 80) : '—',
        formatCurrencyPdf(exp.amount),
      ]),
    });
  }

  // Add page numbers & footer on every page
  const totalPages = doc.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(142, 142, 147);
    doc.text(`HomeSplit • ${data.monthLabel} Financial Report`, margin, pageHeight - 8);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 8, { align: 'right' });
  }

  // Download with TWA/WebView fallback
  try {
    doc.save(data.filename);
    return { method: 'download', filename: data.filename };
  } catch {
    const blob = doc.output('blob');
    const file = new File([blob], data.filename, { type: 'application/pdf' });
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: `HomeSplit Report — ${data.monthLabel}` });
      return { method: 'share', filename: data.filename };
    }
    const url = doc.output('bloburl');
    window.open(url, '_blank', 'noopener,noreferrer');
    return { method: 'bloburl', filename: data.filename };
  }
}
