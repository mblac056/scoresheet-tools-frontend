import * as pdfjsLib from "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.mjs";
import { parseScoresheetText } from "./parser.mjs";
import { createDownload } from "./exporters.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.mjs";

const formatSelection = document.getElementById("format-selection");
const convertButton = document.getElementById("convert-button");
const pdfInput = document.getElementById("pdf-input");
const uploadPanel = document.getElementById("upload-panel");
const uploadTitle = document.getElementById("upload-title");
const uploadSubtitle = document.getElementById("upload-subtitle");
const statusMessage = document.getElementById("status-message");
const spinner = convertButton.querySelector(".spinner");
const arrow = convertButton.querySelector(".arrow");
let extractedScoresheetText = "";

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

  if (file.type !== "application/pdf") {
    setStatus("Please choose a PDF scoresheet.", "error");
    return;
  }

  setBusy(true, "Extracting...");
  setStatus(`Extracting text from ${file.name} locally...`, "info");

  try {
    const text = await extractPdfText(file);
    extractedScoresheetText = text;
    uploadPanel.classList.add("has-file");
    uploadTitle.textContent = file.name;
    uploadSubtitle.textContent = "PDF text extracted locally. Choose a format and convert.";
    formatSelection.classList.add("visible");
    setStatus("PDF text extracted. Choose a format and convert.", "success");
  } catch (error) {
    console.error(error);
    extractedScoresheetText = "";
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
    alert('Please select an output format');
    return;
  }

  const format = formatInput.value;
  
  setBusy(true, "Converting...");
  
  try {
    const scoresheet = parseScoresheetText(rawText);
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

async function extractPdfText(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pages = [];

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const lines = [];
    let currentLine = "";

    for (const item of textContent.items) {
      const text = item.str.trim();
      if (text) currentLine = currentLine ? `${currentLine} ${text}` : text;

      if (item.hasEOL) {
        if (currentLine) lines.push(currentLine);
        currentLine = "";
      }
    }

    if (currentLine) lines.push(currentLine);

    pages.push(lines.join("\n"));
  }

  return pages.join("\n");
}

function downloadFile(download) {
  const blob = new Blob([download.content], { type: download.type });
  const link = document.createElement("a");
  link.href = window.URL.createObjectURL(blob);
  link.download = download.filename;
  link.click();
  window.URL.revokeObjectURL(link.href);
}

function setStatus(message, type) {
  statusMessage.textContent = message;
  statusMessage.className = `status-message ${message ? type : ""}`;
}

function setBusy(isBusy, label = "Convert") {
  spinner.classList.toggle("visible", isBusy);
  arrow.style.display = isBusy ? "none" : "inline";
  convertButton.disabled = isBusy;
  convertButton.textContent = isBusy ? label : "Convert";
  convertButton.appendChild(arrow);
  convertButton.appendChild(spinner);
}

// About panel functionality
document.getElementById('about-button').addEventListener('click', function() {
  document.getElementById('side-panel').classList.add('open');
});

document.getElementById('close-button').addEventListener('click', function() {
  document.getElementById('side-panel').classList.remove('open');
});

// Close panel when clicking outside
document.addEventListener('click', function(event) {
  const sidePanel = document.getElementById('side-panel');
  const aboutButton = document.getElementById('about-button');
  
  // Check if click is outside both the panel and the about button
  if (!sidePanel.contains(event.target) && event.target !== aboutButton) {
    sidePanel.classList.remove('open');
  }
});
