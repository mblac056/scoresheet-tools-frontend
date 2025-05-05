const dropZone = document.getElementById("drop-zone");
const fileInput = document.getElementById("file-input");
const formatSelection = document.getElementById("format-selection");
const convertButton = document.getElementById("convert-button");
const spinner = convertButton.querySelector(".spinner");
const arrow = convertButton.querySelector(".arrow");

// Handle drag and drop events
['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
  dropZone.addEventListener(eventName, preventDefaults, false);
});

function preventDefaults(e) {
  e.preventDefault();
  e.stopPropagation();
}

['dragenter', 'dragover'].forEach(eventName => {
  dropZone.addEventListener(eventName, highlight, false);
});

['dragleave', 'drop'].forEach(eventName => {
  dropZone.addEventListener(eventName, unhighlight, false);
});

function highlight() {
  dropZone.classList.add('drag-over');
}

function unhighlight() {
  dropZone.classList.remove('drag-over');
}

// Handle file selection
dropZone.addEventListener('click', () => {
  fileInput.click();
});

dropZone.addEventListener('drop', handleDrop);
fileInput.addEventListener('change', handleFileSelect);

function handleDrop(e) {
  const dt = e.dataTransfer;
  const file = dt.files[0];
  if (file) {
    // Create a new FileList-like object
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    fileInput.files = dataTransfer.files;
    handleFile(file);
  }
}

function handleFileSelect(e) {
  const file = e.target.files[0];
  handleFile(file);
}

function handleFile(file) {
  if (file && file.type === 'application/pdf') {
    formatSelection.classList.add('visible');
    dropZone.querySelector('.drop-zone-text').textContent = `Selected: ${file.name}`;
  } else {
    alert('Please select a PDF file');
  }
}

// Handle conversion
convertButton.addEventListener('click', async () => {
  const file = fileInput.files[0];
  
  if (!file) {
    alert('Please select a file first');
    return;
  }

  const formatInput = document.querySelector('input[name="formats"]:checked');
  if (!formatInput) {
    alert('Please select an output format');
    return;
  }

  const format = formatInput.value;
  
  // Show loading state
  spinner.classList.add('visible');
  arrow.style.display = 'none';
  convertButton.textContent = 'Converting...';
  
  try {
    let response;
    
    // Handle file conversion
    const formData = new FormData();
    formData.append("file", file);
    formData.append("formats", format);
    
    response = await fetch("https://urek4t8jm3.execute-api.us-east-1.amazonaws.com/convert", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      let errorMessage;
      try {
        const errorData = await response.json();
        errorMessage = errorData.detail || `Server error: ${response.status} ${response.statusText}`;
      } catch (e) {
        errorMessage = `Server error: ${response.status} ${response.statusText}`;
      }
      throw new Error(errorMessage);
    }

    const blob = await response.blob();
    const contentDisposition = response.headers.get("content-disposition");
    const filenameMatch = contentDisposition && contentDisposition.match(/filename="?(.+)"?/);
    const filename = filenameMatch ? filenameMatch[1] : "converted_result";

    const link = document.createElement("a");
    link.href = window.URL.createObjectURL(blob);
    link.download = filename;
    link.click();

    dropZone.querySelector('.drop-zone-text').textContent = 'Conversion complete!';
    setTimeout(() => {
      dropZone.querySelector('.drop-zone-text').textContent = 'Drag and drop files here, or click to select files';
      formatSelection.classList.remove('visible');
      fileInput.value = '';
    }, 3000);
  } catch (err) {
    console.error(err);
    const errorMessage = err.message || 'An unexpected error occurred';
    dropZone.querySelector('.drop-zone-text').textContent = `Error: ${errorMessage}`;
    dropZone.classList.add('error');
    setTimeout(() => {
      dropZone.classList.remove('error');
    }, 3000);
  } finally {
    // Reset button state
    spinner.classList.remove('visible');
    arrow.style.display = 'inline';
    convertButton.textContent = 'Convert';
    convertButton.appendChild(arrow);
    convertButton.appendChild(spinner);
  }
});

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
