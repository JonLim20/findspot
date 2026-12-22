import '@fontsource-variable/figtree';
import { render } from 'preact';
import './style.css';
import { App } from './ui/App';

// After Stop, geotiff.js can still report a download that ended early. That is what was asked for, so it is no error.
addEventListener('unhandledrejection', (e) => {
  if ((e.reason as Error | undefined)?.name === 'AbortError') e.preventDefault();
});

render(<App />, document.getElementById('root')!);
