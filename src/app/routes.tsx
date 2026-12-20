import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '../components/layout/AppLayout';
import { HomePage } from '../pages/HomePage';
import { CreatePage } from '../pages/CreatePage';
import { PianoPage } from '../pages/PianoPage';
import { LibraryPage } from '../pages/LibraryPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<HomePage />} />
        <Route path="create" element={<CreatePage />} />
        <Route path="piano" element={<PianoPage />} />
        <Route path="library" element={<LibraryPage />} />
      </Route>
    </Routes>
  );
}
