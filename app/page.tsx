'use client';
import dynamic from 'next/dynamic';
import { ErrorBoundary } from '../src/components/ErrorBoundary';

// Der Zustand liegt im LocalStorage des Browsers – daher nur clientseitig rendern.
const App = dynamic(() => import('../src/App'), { ssr: false });

export default function Page() {
  return <ErrorBoundary full><App /></ErrorBoundary>;
}
