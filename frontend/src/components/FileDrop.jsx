import { useRef, useState } from "react";
import { FileIcon, UploadSimpleIcon, XIcon } from "@phosphor-icons/react";
import { FILE_LIMIT_LABEL } from "../crypto/share";

export default function FileDrop({ file, onFile, disabled }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  function handleDrop(event) {
    event.preventDefault();
    setDragging(false);
    if (disabled) return;
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) onFile(dropped);
  }

  return (
    <div className={`dropzone${dragging ? " dragging" : ""}${file ? " filled" : ""}`}
      onDragOver={event => { event.preventDefault(); if (!disabled) setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
      onDrop={handleDrop}>
      <input ref={inputRef} type="file" hidden disabled={disabled} onChange={event => {
        if (event.target.files[0]) onFile(event.target.files[0]);
        event.target.value = "";
      }} />
      {file ? <>
        <span className="file-icon"><FileIcon size={23} aria-hidden="true" /></span>
        <span className="file-details">
          <strong>{file.name}</strong>
          <small>{new Intl.NumberFormat(undefined, {
            style: "unit", unit: file.size >= 1_000_000 ? "megabyte" : "kilobyte", maximumFractionDigits: 1
          }).format(file.size / (file.size >= 1_000_000 ? 1_000_000 : 1000))}</small>
        </span>
        <button type="button" className="icon-button" aria-label="Remove file" disabled={disabled} onClick={() => onFile(null)}>
          <XIcon size={20} />
        </button>
      </> : <>
        <span className="file-icon"><UploadSimpleIcon size={23} aria-hidden="true" /></span>
        <button type="button" className="drop-trigger" disabled={disabled} onClick={() => inputRef.current?.click()}>
          <strong>Choose a file</strong><span> or drag it here</span>
          <small>One file, up to {FILE_LIMIT_LABEL}</small>
        </button>
      </>}
    </div>
  );
}
