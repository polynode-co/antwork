"use client"

import { useState, useEffect } from 'react';
import { useParams } from 'next/navigation';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { InviteMemberDialog } from '@/components/workspace/invite-member-dialog';
import { TeamMembersTable } from '@/components/workspace/team-members-table';
import { PendingInvitations } from '@/components/workspace/pending-invitations';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Users, UserPlus } from 'lucide-react';
import { WorkspaceRole, BrandDNA } from '@/types/database';
import { getImageUrl } from '@/lib/image-utils';
import { getDocFromServer, getDoc, doc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export default function TeamPage() {
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  const { user } = useAuth();
  const { currentWorkspace } = useWorkspace();
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [userRole, setUserRole] = useState<WorkspaceRole>('member');
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (currentWorkspace && user) {
      // Determine user's role
      if (currentWorkspace.ownerId === user.uid) {
        setUserRole('owner');
      } else {
        const memberDetail = currentWorkspace.memberDetails?.find(
          (m) => m.userId === user.uid
        );
        setUserRole(memberDetail?.role || 'member');
      }
    }
  }, [currentWorkspace, user]);

  // Load logo from brand DNA
  useEffect(() => {
    // Clear logo immediately when workspace changes to prevent showing stale data
    setLogoUrl(null)
    
    const loadLogo = async () => {
      if (!workspaceId) return;
      try {
        // Try getDocFromServer first to bypass cache, fallback to getDoc if it fails
        let brandDnaDoc
        try {
          brandDnaDoc = await getDocFromServer(doc(db, 'brand_dna', workspaceId))
        } catch (serverError) {
          // Fallback to regular getDoc if getDocFromServer fails (e.g., offline)
          console.warn('getDocFromServer failed, using getDoc:', serverError)
          brandDnaDoc = await getDoc(doc(db, 'brand_dna', workspaceId))
        }
        
        if (brandDnaDoc.exists()) {
          const brandDna = brandDnaDoc.data() as BrandDNA;
          const logo = brandDna.brandIdentity?.branding?.logo;
          setLogoUrl(logo || null);
        } else {
          setLogoUrl(null)
        }
      } catch (error) {
        console.error('Error loading logo:', error);
        setLogoUrl(null)
      }
    };
    loadLogo();
  }, [workspaceId]);

  const handleRefresh = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  if (!currentWorkspace || !user) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-sm text-gray-500">Loading...</p>
      </div>
    );
  }

  // Check if user has permission to view team page
  const canManageTeam = userRole === 'owner' || userRole === 'admin';

  // Get icon from name
  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase();
    return name.substring(0, 1).toUpperCase();
  };

  return (
    <div className="flex-1 overflow-auto py-4 sm:py-6 bg-palette-cream relative">
      {/* Decorative Background Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-15 transform -rotate-12" />
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-15 transform rotate-45" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-25 transform rotate-12" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-15 transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-15 transform rotate-20" />
          <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-15 transform -rotate-15" />
          <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-15 transform rotate-60" />
          <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-15 transform -rotate-25" />
          <Image src="/logo.svg" alt="" width={36} height={36} className="absolute top-[70%] right-[30%] opacity-15 transform rotate-35" />
          <Image src="/logo.svg" alt="" width={22} height={22} className="absolute bottom-[25%] left-[30%] opacity-15 transform -rotate-45" />
        </div>

        {/* Top right circle */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-gradient-to-br from-blue-100/30 to-purple-100/30 rounded-full blur-3xl" />
        {/* Bottom left circle */}
        <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-gradient-to-tr from-orange-100/20 to-pink-100/20 rounded-full blur-3xl" />
        {/* Middle circle */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-gradient-to-br from-green-100/20 to-blue-100/20 rounded-full blur-3xl" />
        
        {/* Decorative shapes */}
        <div className="absolute top-20 right-1/4 w-4 h-4 bg-blue-400/20 rounded-full animate-pulse" />
        <div className="absolute top-40 left-1/4 w-3 h-3 bg-purple-400/20 rounded-full animate-pulse delay-75" />
        <div className="absolute bottom-40 right-1/3 w-5 h-5 bg-orange-400/20 rounded-full animate-pulse delay-150" />
        <div className="absolute top-60 right-1/2 w-2 h-2 bg-green-400/20 rounded-full animate-pulse delay-300" />
      </div>

      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 relative z-10">
        {/* Enhanced Header */}
        <div className="relative">
          <div className="absolute inset-0 bg-gradient-to-r from-blue-500/5 via-purple-500/5 to-pink-500/5 rounded-2xl blur-xl" />
          <div className="relative bg-transparent backdrop-blur-0 border-transparent rounded-2xl p-4 sm:p-6 md:p-8 shadow-none">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
              <div className="flex items-center gap-3 sm:gap-4">
                <div className="relative">
                  {logoUrl ? (
                    <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 relative border border-gray-200 rounded-lg overflow-hidden bg-white shadow-sm">
                      <Image
                        src={getImageUrl(logoUrl) || logoUrl}
                        alt={`${currentWorkspace.name} logo`}
                        fill
                        className="object-contain p-1"
                        unoptimized
                      />
                    </div>
                  ) : (
                    <div className="w-12 h-12 sm:w-14 sm:h-14 md:w-16 md:h-16 relative border border-gray-200 rounded-lg bg-white shadow-sm flex items-center justify-center">
                      <span className="text-gray-400 font-bold text-2xl">
                        {getIcon(currentWorkspace.name)}
                      </span>
                    </div>
                  )}
                </div>
                <div>
                  <h1 className="text-xl sm:text-2xl md:text-3xl font-bold bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-transparent">
                    Team Members
                  </h1>
                  <p className="text-gray-600 mt-1 text-sm sm:text-base">
                    Manage team members and invitations for {currentWorkspace.name}
                  </p>
                </div>
              </div>
              {canManageTeam && (
                <div className="flex-shrink-0">
                  <InviteMemberDialog workspaceId={workspaceId} onInviteSent={handleRefresh} />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Enhanced Tabs */}
        <Tabs defaultValue="members" className="w-full">
          <TabsList className="bg-white border-gray-300 rounded-lg p-1 h-auto shadow-sm">
            <TabsTrigger 
              value="members" 
              className="flex items-center gap-2 px-4 py-2.5 data-[state=active]:bg-gradient-to-r data-[state=active]:from-palette-gold data-[state=active]:to-yellow-400 data-[state=active]:text-palette-navy data-[state=active]:font-semibold transition-all duration-200"
            >
              <Users className="h-4 w-4" />
              Members
            </TabsTrigger>
            {canManageTeam && (
              <TabsTrigger 
                value="invitations" 
                className="flex items-center gap-2 px-4 py-2.5 data-[state=active]:bg-gradient-to-r data-[state=active]:from-palette-gold data-[state=active]:to-yellow-400 data-[state=active]:text-palette-navy data-[state=active]:font-semibold transition-all duration-200"
              >
                <UserPlus className="h-4 w-4" />
                Pending Invitations
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="members" className="mt-6">
            <TeamMembersTable
              workspaceId={workspaceId}
              currentUserId={user.uid}
              currentUserRole={userRole}
              refreshTrigger={refreshTrigger}
            />
          </TabsContent>

          {canManageTeam && (
            <TabsContent value="invitations" className="mt-6">
              <PendingInvitations workspaceId={workspaceId} refreshTrigger={refreshTrigger} />
            </TabsContent>
          )}
        </Tabs>
      </div>
    </div>
  );
}

