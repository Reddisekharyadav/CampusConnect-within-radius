import { useMemo, useState } from "react";
import { useCampusRadiusController } from "./hooks/useCampusRadius";
import { MainScreen, PermissionScreen, ProfileScreen } from "./components/CampusScreens";
import { NearbyDevicesScreen } from "./components/NearbyDevicesPanel";
import { OfflineIndicator } from "./components/PWAInstallButton";

function readInitialInviteToken(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const token = new URLSearchParams(window.location.search).get("hi")?.trim();
  return token && token.length >= 8 ? token : undefined;
}

export default function App() {
  const campus = useCampusRadiusController();
  const initialInviteToken = useMemo(() => readInitialInviteToken(), []);
  const [inviteModeActive, setInviteModeActive] = useState(Boolean(initialInviteToken));

  if (inviteModeActive || campus.screen === "devices") {
    return (
      <>
        <NearbyDevicesScreen
          initialInviteToken={initialInviteToken}
          onBackToLanding={() => {
            setInviteModeActive(false);
            campus.setScreen("permission");
          }}
          onOpenCampusMap={() => {
            setInviteModeActive(false);
            campus.continueWithDemoLocation(true);
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (campus.screen === "permission") {
    return (
      <>
        <PermissionScreen
          gender={campus.gender}
          setGender={campus.setGender}
          activityTags={campus.activityTags}
          onToggleActivityTag={campus.toggleActivityTag}
          dailyStreak={campus.dailyStreak}
          onEnterAnonymous={campus.enterAnonymouslyWithLocation}
          onOpenNearbyDevices={campus.openNearbyDevicesStandalone}
          onContinueWithProfile={campus.requestPermission}
          onDemo={() => campus.continueWithDemoLocation(true)}
          permissionMessage={campus.permissionMessage}
        />
        <OfflineIndicator />
      </>
    );
  }

  if (campus.screen === "profile") {
    return (
      <>
        <ProfileScreen
          username={campus.username}
          bio={campus.bio}
          setUsername={campus.setUsername}
          setBio={campus.setBio}
          activityTags={campus.activityTags}
          onToggleActivityTag={campus.toggleActivityTag}
          dailyStreak={campus.dailyStreak}
          onSave={campus.saveProfile}
          onSkipAnonymous={campus.skipToAnonymous}
          error={campus.error}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <>
      <MainScreen
        activeTab={campus.activeTab}
        setActiveTab={campus.setActiveTab}
        activeHandle={campus.activeHandle}
        isAnonymous={campus.isAnonymous}
        onToggleAnonymous={campus.toggleAnonymousMode}
        onShuffleAlias={campus.shuffleAlias}
        onEditProfile={() => campus.setScreen("profile")}
        activityTags={campus.activityTags}
        onToggleActivityTag={campus.toggleActivityTag}
        dailyStreak={campus.dailyStreak}
        gender={campus.gender}
        setGender={campus.setGender}
        isVisible={campus.isVisible}
        setIsVisible={campus.setIsVisible}
        radius={campus.radius}
        setRadius={campus.setRadius}
        coords={campus.coords}
        isDemoMode={campus.isDemoMode}
        onMoveDemoCoords={campus.moveDemoCoords}
        nearbyUsers={campus.nearbyUsers}
        loading={campus.loading}
        refreshing={campus.refreshing}
        error={campus.error}
        viewMode={campus.viewMode}
        setViewMode={campus.setViewMode}
        listTab={campus.listTab}
        setListTab={campus.setListTab}
        favorites={campus.favorites}
        favoriteUsernames={campus.favoriteUsernames}
        onToggleFavorite={campus.toggleFavorite}
        blockedUsers={campus.blockedUsers}
        blockedUsernames={campus.blockedUsernames}
        onBlockUser={campus.handleBlockUser}
        onUnblockUser={campus.handleUnblockUser}
        loungeMessages={campus.loungeMessages}
        activePeer={campus.activePeer}
        onSelectPeer={campus.setActivePeer}
        directMessages={campus.directMessages}
        dmThreads={campus.dmThreads}
        notifications={campus.notifications}
        unreadNotificationsCount={campus.unreadNotificationsCount}
        browserNotifPermission={campus.browserNotifPermission}
        onRequestBrowserNotif={campus.requestBrowserNotificationPermission}
        onMarkNotificationRead={campus.handleMarkNotificationRead}
        onOpenNotification={campus.openNotification}
        onSendLounge={campus.handleSendLounge}
        onSendDirect={campus.handleSendDirect}
        onOpenChatWithUser={campus.openChatWithUser}
        mediaItems={campus.mediaItems}
        selectedReelId={campus.selectedReelId}
        onPublishMedia={campus.handlePublishMedia}
        onImportMediaDrop={campus.handleImportMediaDrop}
        onToggleMediaLike={campus.handleToggleMediaLike}
        onAddMediaComment={campus.handleAddMediaComment}
        onOpenMediaItem={campus.openMediaItem}
        chatOpen={campus.chatOpen}
        setChatOpen={campus.setChatOpen}
        chatMessages={campus.chatMessages}
        chatInput={campus.chatInput}
        setChatInput={campus.setChatInput}
        chatLoading={campus.chatLoading}
        onRefresh={() => campus.syncAndFetch(true)}
        onSendChat={campus.sendChat}
      />
      <OfflineIndicator />
    </>
  );
}
