import { Routes, Route, Navigate } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { ProtectedRoute } from "./components/layout/ProtectedRoute";
import { useAuth } from "./hooks/useAuth";

import HomePage from "./pages/HomePage";
import LoginPage from "./pages/auth/LoginPage";
import SignupPage from "./pages/auth/SignupPage";
import NewDocPage from "./pages/document/NewDocPage";
import DocPage from "./pages/document/DocPage";
import EditDocPage from "./pages/document/EditDocPage";
import ProfilePage from "./pages/user/ProfilePage";
import SettingsPage from "./pages/user/SettingsPage";
import SearchPage from "./pages/search/SearchPage";
import NewGroupPage from "./pages/group/NewGroupPage";
import GroupPage from "./pages/group/GroupPage";
import GroupMembersPage from "./pages/group/GroupMembersPage";
import GroupInvitesPage from "./pages/group/GroupInvitesPage";
import GroupRequestsPage from "./pages/group/GroupRequestsPage";
import GroupSettingsPage from "./pages/group/GroupSettingsPage";
import JoinGroupPage from "./pages/group/JoinGroupPage";
import GroupListPage from "./pages/group/GroupListPage";
import LibraryPage from "./pages/library/LibraryPage";
import MuxPage from "./pages/mux/MuxPage";
import CollectionsPage from "./pages/collections/CollectionsPage";
import CollectionPage from "./pages/collections/CollectionPage";
import NotFoundPage from "./pages/errors/NotFoundPage";
import OAuthConsentPage from "./pages/oauth/OAuthConsentPage";
import WhatsNewPage from "./pages/whatsnew/WhatsNewPage";
import SecretLinkPage from "./pages/link/SecretLinkPage";
import PlannerPage from "./pages/planner/PlannerPage";

function HomeRedirect() {
  const { isLoggedIn, isLoading } = useAuth();
  if (isLoading) return null;
  return isLoggedIn ? <Navigate to="/new" replace /> : <HomePage />;
}

/** Focus now lives on Activities (its default tab); keep old /focus links working. */
function FocusRedirect() {
  const { user } = useAuth();
  return user ? <Navigate to={`/${user.handle}`} replace /> : null;
}

export default function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        {/* Public */}
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/search" element={<SearchPage />} />
        {/* Trending lives at the bottom of Search now; keep old links working. */}
        <Route path="/trending" element={<Navigate to="/search" replace />} />
        <Route path="/docs/:slug" element={<DocPage />} />
        <Route path="/s/:key" element={<SecretLinkPage />} />
        <Route path="/join/:code" element={<JoinGroupPage />} />
        <Route path="/whats-new" element={<WhatsNewPage />} />

        {/* Auth required */}
        <Route path="/new" element={<ProtectedRoute><NewDocPage /></ProtectedRoute>} />
        <Route path="/paste" element={<ProtectedRoute><NewDocPage /></ProtectedRoute>} />
        <Route path="/docs/:slug/edit" element={<ProtectedRoute><EditDocPage /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
        <Route path="/groups" element={<ProtectedRoute><GroupListPage /></ProtectedRoute>} />
        <Route path="/groups/new" element={<ProtectedRoute><NewGroupPage /></ProtectedRoute>} />
        <Route path="/groups/:slug/members" element={<ProtectedRoute><GroupMembersPage /></ProtectedRoute>} />
        <Route path="/groups/:slug/invites" element={<ProtectedRoute><GroupInvitesPage /></ProtectedRoute>} />
        <Route path="/groups/:slug/requests" element={<ProtectedRoute><GroupRequestsPage /></ProtectedRoute>} />
        <Route path="/groups/:slug/settings" element={<ProtectedRoute><GroupSettingsPage /></ProtectedRoute>} />
        <Route path="/groups/:slug" element={<GroupPage />} />

        <Route path="/library" element={<ProtectedRoute><LibraryPage /></ProtectedRoute>} />
        {/* Shared with me and Saved are tabs of the Library now; keep old links working. */}
        <Route path="/shared" element={<Navigate to="/library?view=shared" replace />} />
        <Route path="/saved"  element={<Navigate to="/library?view=saved" replace />} />
        <Route path="/focus"  element={<ProtectedRoute><FocusRedirect /></ProtectedRoute>} />
        <Route path="/mux"    element={<ProtectedRoute><MuxPage /></ProtectedRoute>} />
        <Route path="/planner" element={<ProtectedRoute><PlannerPage /></ProtectedRoute>} />
        <Route path="/collections" element={<ProtectedRoute><CollectionsPage /></ProtectedRoute>} />
        <Route path="/collections/:id" element={<ProtectedRoute><CollectionPage /></ProtectedRoute>} />
        <Route path="/oauth/authorize" element={<ProtectedRoute><OAuthConsentPage /></ProtectedRoute>} />

        {/* Handle routes last — must be after /groups, /docs, etc. */}
        <Route path="/:handle" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
