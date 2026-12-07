import { render } from 'preact';
import '@xterm/xterm/css/xterm.css';
import './ui/styles.css';
import { App } from './ui/App';

render(<App />, document.getElementById('app')!);
