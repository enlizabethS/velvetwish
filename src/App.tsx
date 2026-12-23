import { Navigate, Route, Routes } from 'react-router-dom';
import Landing from './pages/Landing';
import Auth from './pages/Auth';
import Dashboard from './pages/Dashboard';
import Editor from './pages/Editor';
import PublicWishlistPage from './pages/PublicWishlist';
import ReservationPage from './pages/Reservation';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/auth" element={<Auth />} />
      <Route path="/app" element={<Dashboard />} />
      <Route path="/app/w/:id" element={<Editor />} />
      <Route path="/w/:slug" element={<PublicWishlistPage />} />
      <Route path="/r/:token" element={<ReservationPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
