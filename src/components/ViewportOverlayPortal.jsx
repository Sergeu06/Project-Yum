import ReactDOM from "react-dom";

function ViewportOverlayPortal({ children }) {
  if (typeof document === "undefined") {
    return null;
  }

  // Portal to <body> keeps fullscreen overlays viewport-based
  // and unaffected by transformed/contained page wrappers.
  return ReactDOM.createPortal(children, document.body);
}

export default ViewportOverlayPortal;
