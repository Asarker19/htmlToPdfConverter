const form = document.querySelector("#convert-form");
const urlInput = document.querySelector("#url");
const button = document.querySelector("#convert-button");
const buttonLabel = document.querySelector("#button-label");
const saveButton = document.querySelector("#save-button");
const screenCaptureInput = document.querySelector("#screen-capture");
const status = document.querySelector("#status");
let pageReady = false;

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form.reportValidity()) return;

  button.disabled = true;
  saveButton.disabled = true;
  pageReady = false;
  buttonLabel.textContent = "Opening page…";
  status.dataset.state = "";
  status.textContent = "Opening the website in the app browser.";

  try {
    const result = await window.pdfConverter.openPage(urlInput.value.trim());
    pageReady = true;
    status.textContent = result.alreadyOpen
      ? "Page is already open. Sign in if needed, then save the current page."
      : "Page opened. Sign in if needed, then return here to save the current page.";
  } catch (error) {
    status.dataset.state = "error";
    status.textContent = error.message || "Could not open this website. Check the URL and try again.";
  } finally {
    button.disabled = false;
    saveButton.disabled = !pageReady;
    buttonLabel.textContent = "Open website";
  }
});

saveButton.addEventListener("click", async () => {
  button.disabled = true;
  saveButton.disabled = true;
  saveButton.textContent = "Preparing PDF…";
  status.dataset.state = "";
  status.textContent = screenCaptureInput.checked
    ? "Capturing the page as it appears on screen."
    : "Preparing a sharp, text-based PDF.";

  try {
    const result = await window.pdfConverter.saveCurrentPage(screenCaptureInput.checked);
    if (result.canceled) {
      status.textContent = "Save canceled. Your PDF was not created.";
      return;
    }

    status.dataset.state = "success";
    status.textContent = `PDF saved to ${result.filePath}`;
  } catch (error) {
    status.dataset.state = "error";
    status.textContent = error.message || "Could not save this page as a PDF.";
  } finally {
    button.disabled = false;
    saveButton.disabled = false;
    saveButton.textContent = "Save current page as PDF";
  }
});
