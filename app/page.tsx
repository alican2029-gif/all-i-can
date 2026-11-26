'use client';
import dynamic from 'next/dynamic';

// Der Zustand liegt im LocalStorage des Browsers – daher nur clientseitig rendern.
const App = dynamic(() => import('../src/App'), { ssr: false });

export default function Page() {
  return <App />;
}
