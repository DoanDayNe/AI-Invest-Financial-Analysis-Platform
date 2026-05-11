import * as pdfjsLib from 'pdfjs-dist';

pdfjsLib.GlobalWorkerOptions.workerSrc = `//cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.js`;

export interface ParsedPDFResult {
  tableImages: string[];
  notesText: string;
  isFallback: boolean;
}

export const processFinancialPDF = async (file: File): Promise<ParsedPDFResult> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  
  const numPages = pdf.numPages;
  
  let tablePagesSet = new Set<number>();
  let notesStartPage = -1;
  let notesEndPage = -1;
  
  let fullTextByPage: string[] = [];

  for (let i = 1; i <= numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    const pageText = textContent.items.map((item: any) => item.str).join(' ');
    fullTextByPage.push(pageText);
    const upperText = pageText.toUpperCase().replace(/\s+/g, '');
    
    // Heuristics for Table Pages
    if (
      upperText.includes('CÂNĐỐIKẾTOÁN') || 
      upperText.includes('B01-DN') ||
      upperText.includes('B01A-DN') ||
      upperText.includes('TÌNHHÌNHTÀICHÍNH')
    ) {
      tablePagesSet.add(i);
    }
    if (
      upperText.includes('KẾTQUẢHOẠTĐỘNG') || 
      upperText.includes('KẾTQUẢKINHDOANH') || 
      upperText.includes('B02-DN')
    ) {
      tablePagesSet.add(i);
    }
    if (
      upperText.includes('LƯUCHUYỂNTIỀNTỆ') || 
      upperText.includes('B03-DN')
    ) {
      tablePagesSet.add(i);
    }
    
    // Heuristics for Notes
    if (
      notesStartPage === -1 && 
      (upperText.includes('THUYẾTMINHBÁOCÁO') || upperText.includes('B09-DN'))
    ) {
      notesStartPage = i;
    }
  }

  const totalTextLength = fullTextByPage.join('').replace(/\s+/g, '').length;
  const isScanned = totalTextLength < 1000;

  // Fallback if heuristics fail or scanned PDF
  if (isScanned || tablePagesSet.size === 0) {
    return { tableImages: [], notesText: "", isFallback: true };
  }
  
  const tableImages: string[] = [];
  const tablePagesArr = Array.from(tablePagesSet).sort((a,b) => a-b);
  
  for (const pageNum of tablePagesArr) {
    if (pageNum > numPages) continue;
    const page = await pdf.getPage(pageNum);
    const viewport = page.getViewport({ scale: 2.0 });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) continue;
    
    canvas.height = viewport.height;
    canvas.width = viewport.width;
    
    await page.render({ canvasContext: context, viewport: viewport }).promise;
    
    const base64Image = canvas.toDataURL('image/png').split(',')[1];
    tableImages.push(base64Image);
  }

  let notesText = "";
  if (notesStartPage !== -1) {
    notesEndPage = numPages; 
    const MAX_NOTES_PAGES = 30;
    const endIdx = Math.min(notesEndPage, notesStartPage + MAX_NOTES_PAGES);
    for (let i = notesStartPage - 1; i < endIdx; i++) {
      notesText += fullTextByPage[i] + "\n\n";
    }
  }

  return { tableImages, notesText, isFallback: false };
};
