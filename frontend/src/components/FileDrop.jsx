import { useRef, useState } from "react";

export default function FileDrop({ file, onFile }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) onFile(dropped);
  }

  return (
    <div
      className={`dropzone${dragging ? " dragging" : ""}`}
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
      role="button"
      tabIndex={0}
    >
      <input
        ref={inputRef}
        type="file"
        hidden
        onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])}
      />
      {file ? (
        <>
          <div className="file-name">{file.name}</div>
          <div className="hint">{(file.size / 1024).toFixed(1)} KB -- click to select a different file</div>
        </>
      ) : (
        <>
          <div className="file-name">drop file // or click to browse</div>
          <div className="hint">nothing leaves this browser unencrypted</div>
        </>
      )}
    </div>
  );
}
