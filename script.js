import { parseScoresheetText } from "./parser.mjs";
import { createDownload } from "./exporters.mjs";
import { pdfDocumentToText } from "./pdf-text.mjs";

// Keep in step with the pdfjs-dist version in package.json.
const PDFJS_BASE_URL = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build";
let pdfjsLibPromise = null;

const formatSelection = document.getElementById("format-selection");
const convertButton = document.getElementById("convert-button");
const pdfInput = document.getElementById("pdf-input");
const uploadPanel = document.getElementById("upload-panel");
const uploadTitle = document.getElementById("upload-title");
const uploadSubtitle = document.getElementById("upload-subtitle");
const statusMessage = document.getElementById("status-message");
const spinner = convertButton.querySelector(".spinner");
const arrow = convertButton.querySelector(".arrow");
const convertLabel = convertButton.querySelector(".label");
let extractedScoresheetText = "";
let parsedScoresheet = null;

pdfInput.addEventListener("change", async (event) => {
  const file = event.target.files[0];
  await handlePdfFile(file);
  pdfInput.value = "";
});

["dragenter", "dragover"].forEach((eventName) => {
  uploadPanel.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    uploadPanel.classList.add("drag-over");
  });
});

["dragleave", "drop"].forEach((eventName) => {
  uploadPanel.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.stopPropagation();
    uploadPanel.classList.remove("drag-over");
  });
});

uploadPanel.addEventListener("drop", async (event) => {
  await handlePdfFile(event.dataTransfer.files[0]);
});

async function handlePdfFile(file) {
  if (!file) return;

  // Some systems report an empty MIME type for dropped files, so also accept the extension.
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    setStatus("Please choose a PDF scoresheet.", "error");
    return;
  }

  setBusy(true, "Extracting...");
  setStatus(`Extracting text from ${file.name} locally...`, "info");

  try {
    const text = await extractPdfText(file);
    extractedScoresheetText = text;
    parsedScoresheet = null;
    uploadPanel.classList.add("has-file");
    uploadTitle.textContent = file.name;
    uploadSubtitle.textContent = "PDF text extracted locally. Choose a format and convert.";
    formatSelection.classList.add("visible");
    setStatus("PDF text extracted. Choose a format and convert.", "success");
  } catch (error) {
    console.error(error);
    extractedScoresheetText = "";
    parsedScoresheet = null;
    uploadPanel.classList.remove("has-file");
    uploadTitle.textContent = "Upload PDF scoresheet";
    uploadSubtitle.textContent = "Original BHS PDF scoresheets only, not scans or images";
    setStatus(`Error extracting PDF text: ${error.message || "An unexpected error occurred"}`, "error");
  } finally {
    setBusy(false);
  }
}

// Handle conversion
convertButton.addEventListener('click', async () => {
  const rawText = extractedScoresheetText;

  if (!rawText.trim()) {
    setStatus("Upload a PDF scoresheet before converting.", "error");
    return;
  }

  const formatInput = document.querySelector('input[name="formats"]:checked');
  if (!formatInput) {
    setStatus("Please select an output format.", "error");
    return;
  }

  const format = formatInput.value;

  setBusy(true, "Converting...");

  try {
    // Parse once per upload; switching formats only re-runs the exporter.
    parsedScoresheet ||= parseScoresheetText(rawText);
    const scoresheet = parsedScoresheet;
    const download = createDownload(format, scoresheet);

    downloadFile(download);

    const warningText = scoresheet.warnings.length ? ` ${scoresheet.warnings.join(" ")}` : "";
    setStatus(`Parsed ${scoresheet.groups.length} groups and downloaded ${download.filename}.${warningText}`, scoresheet.warnings.length ? "warning" : "success");
  } catch (err) {
    console.error(err);
    const errorMessage = err.message || 'An unexpected error occurred';
    setStatus(`Error: ${errorMessage}`, "error");
  } finally {
    setBusy(false);
  }
});

function loadPdfjs() {
  // Loaded on first upload so the rest of the page works even if the CDN is
  // slow or blocked. A failed load is retried on the next upload.
  pdfjsLibPromise ||= import(`${PDFJS_BASE_URL}/pdf.mjs`)
    .then((pdfjsLib) => {
      pdfjsLib.GlobalWorkerOptions.workerSrc = `${PDFJS_BASE_URL}/pdf.worker.mjs`;
      return pdfjsLib;
    })
    .catch((error) => {
      pdfjsLibPromise = null;
      throw new Error(`Could not load the PDF reader. Check your connection and try again. (${error.message})`);
    });
  return pdfjsLibPromise;
}

async function extractPdfText(file) {
  const [pdfjsLib, buffer] = await Promise.all([loadPdfjs(), file.arrayBuffer()]);
  const loadingTask = pdfjsLib.getDocument({ data: buffer });

  try {
    return await pdfDocumentToText(await loadingTask.promise);
  } finally {
    // Release the document and its worker-side data.
    await loadingTask.destroy();
  }
}

function downloadFile(download) {
  const blob = new Blob([download.content], { type: download.type });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = download.filename;
  link.click();
  // Revoking in the same tick can cancel the download in some browsers.
  setTimeout(() => window.URL.revokeObjectURL(url), 1000);
}

function setStatus(message, type) {
  statusMessage.textContent = message;
  statusMessage.className = `status-message ${message ? type : ""}`;
}

function setBusy(isBusy, label = "Convert") {
  spinner.classList.toggle("visible", isBusy);
  arrow.style.display = isBusy ? "none" : "inline";
  convertButton.disabled = isBusy;
  convertLabel.textContent = isBusy ? label : "Convert";
}

// About panel functionality
const sidePanel = document.getElementById('side-panel');
const aboutButton = document.getElementById('about-button');

aboutButton.addEventListener('click', function() {
  sidePanel.classList.add('open');
});

document.getElementById('close-button').addEventListener('click', function() {
  sidePanel.classList.remove('open');
});

// Close panel when clicking outside
document.addEventListener('click', function(event) {
  // Check if click is outside both the panel and the about button
  if (!sidePanel.contains(event.target) && event.target !== aboutButton) {
    sidePanel.classList.remove('open');
  }
});
