import { DatabaseService } from '@/services/database-service';

/**
 * Sample data seeding script for PostPilot database hierarchy
 * Run this to populate your Firestore with sample teams, projects, and campaigns
 */

export async function seedSampleData(userId: string) {
  try {
    console.log('🌱 Starting to seed sample data...');

    // Create Team A (Business F)
    const teamAId = await DatabaseService.createTeam(userId, {
      name: 'Team A - equivalent to business F',
      description: 'Main business team for social media management'
    });
    console.log('✅ Created Team A:', teamAId);

    // Create Team B (Business V)
    const teamBId = await DatabaseService.createTeam(userId, {
      name: 'Team B Team A - equivalent to business V',
      description: 'Secondary business team for different brand'
    });
    console.log('✅ Created Team B:', teamBId);

    // Create projects for Team A
    const projectA1Id = await DatabaseService.createProject(userId, {
      name: 'Project A (social media connections are made here)',
      description: 'Primary social media project for Team A',
      teamId: teamAId,
      settings: {
        socialMediaConnections: {
          twitter: true,
          linkedin: true,
          instagram: true,
          facebook: false,
          tiktok: false
        }
      }
    });

    const projectA2Id = await DatabaseService.createProject(userId, {
      name: 'Project B (social media connections are made here)',
      description: 'Secondary social media project for Team A',
      teamId: teamAId,
      settings: {
        socialMediaConnections: {
          twitter: true,
          linkedin: false,
          instagram: true,
          facebook: true,
          tiktok: false
        }
      }
    });

    const projectA3Id = await DatabaseService.createProject(userId, {
      name: 'Project C (social media connections are made here)',
      description: 'Tertiary social media project for Team A',
      teamId: teamAId,
      settings: {
        socialMediaConnections: {
          twitter: false,
          linkedin: true,
          instagram: false,
          facebook: false,
          tiktok: true
        }
      }
    });

    console.log('✅ Created Projects for Team A:', { projectA1Id, projectA2Id, projectA3Id });

    // Create projects for Team B
    const projectB1Id = await DatabaseService.createProject(userId, {
      name: 'Project A (social media connections are made here)',
      description: 'Primary social media project for Team B',
      teamId: teamBId,
      settings: {
        socialMediaConnections: {
          twitter: true,
          linkedin: true,
          instagram: true,
          facebook: true,
          tiktok: true
        }
      }
    });

    const projectB2Id = await DatabaseService.createProject(userId, {
      name: 'Project B (social media connections are made here)',
      description: 'Secondary social media project for Team B',
      teamId: teamBId,
      settings: {
        socialMediaConnections: {
          twitter: true,
          linkedin: true,
          instagram: false,
          facebook: true,
          tiktok: false
        }
      }
    });

    const projectB3Id = await DatabaseService.createProject(userId, {
      name: 'Project C (social media connections are made here)',
      description: 'Tertiary social media project for Team B',
      teamId: teamBId,
      settings: {
        socialMediaConnections: {
          twitter: false,
          linkedin: false,
          instagram: true,
          facebook: false,
          tiktok: true
        }
      }
    });

    console.log('✅ Created Projects for Team B:', { projectB1Id, projectB2Id, projectB3Id });

    // Create campaigns for each project
    const projects = [
      { id: projectA1Id, name: 'Project A1' },
      { id: projectA2Id, name: 'Project A2' },
      { id: projectA3Id, name: 'Project A3' },
      { id: projectB1Id, name: 'Project B1' },
      { id: projectB2Id, name: 'Project B2' },
      { id: projectB3Id, name: 'Project B3' }
    ];

    const campaignIds = [];

    for (const project of projects) {
      // Create Campaign X
      const campaignXId = await DatabaseService.createCampaign(userId, {
        name: 'Campaign X',
        description: `Primary campaign for ${project.name}`,
        projectId: project.id,
        settings: {
          targetAudience: 'Tech professionals',
          contentTheme: 'Industry insights',
          postingFrequency: 'daily'
        }
      });

      // Create Campaign Y
      const campaignYId = await DatabaseService.createCampaign(userId, {
        name: 'Campaign Y',
        description: `Secondary campaign for ${project.name}`,
        projectId: project.id,
        settings: {
          targetAudience: 'General audience',
          contentTheme: 'Educational content',
          postingFrequency: 'weekly'
        }
      });

      // Create Campaign Z
      const campaignZId = await DatabaseService.createCampaign(userId, {
        name: 'Campaing Z', // Note: keeping the typo as in the original
        description: `Tertiary campaign for ${project.name}`,
        projectId: project.id,
        settings: {
          targetAudience: 'Engaged followers',
          contentTheme: 'Behind the scenes',
          postingFrequency: 'custom',
          customSchedule: {
            days: ['monday', 'wednesday', 'friday'],
            times: ['09:00', '18:00']
          }
        }
      });

      campaignIds.push({ project: project.name, campaigns: [campaignXId, campaignYId, campaignZId] });
    }

    console.log('✅ Created Campaigns:', campaignIds);

    // Create some sample scheduled posts
    const now = new Date();
    const samplePosts: Array<{
      campaignId: string;
      content: { text: string; hashtags: string[]; mentions: string[] };
      scheduledFor: Date;
      platforms: ('twitter' | 'linkedin' | 'instagram' | 'facebook' | 'tiktok')[];
    }> = [
      {
        campaignId: campaignIds[0].campaigns[0], // First campaign
        content: {
          text: "Exploring AI's potential to revolutionize how we work and create. The future is here! 🚀 #AI #Innovation #FutureOfWork",
          hashtags: ['AI', 'Innovation', 'FutureOfWork'],
          mentions: []
        },
        scheduledFor: new Date(now.getTime() + 24 * 60 * 60 * 1000), // Tomorrow
        platforms: ['twitter', 'linkedin']
      },
      {
        campaignId: campaignIds[0].campaigns[1], // Second campaign
        content: {
          text: "Unlocking the future of social media automation. Let AI handle your content while you focus on strategy! 📈 #SocialMedia #Automation",
          hashtags: ['SocialMedia', 'Automation'],
          mentions: []
        },
        scheduledFor: new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000), // Day after tomorrow
        platforms: ['twitter', 'instagram']
      }
    ];

    for (const post of samplePosts) {
      await DatabaseService.createScheduledPost(userId, post);
    }

    console.log('✅ Created sample scheduled posts');

    console.log('🎉 Sample data seeding completed successfully!');
    console.log('📊 Summary:');
    console.log(`   - 2 Teams created`);
    console.log(`   - 6 Projects created (3 per team)`);
    console.log(`   - 18 Campaigns created (3 per project)`);
    console.log(`   - 2 Sample scheduled posts created`);

    return {
      teams: [teamAId, teamBId],
      projects: [projectA1Id, projectA2Id, projectA3Id, projectB1Id, projectB2Id, projectB3Id],
      campaigns: campaignIds.flatMap(c => c.campaigns)
    };

  } catch (error) {
    console.error('❌ Error seeding sample data:', error);
    throw error;
  }
}

// Helper function to clear all sample data (use with caution!)
export async function clearSampleData(userId: string) {
  try {
    console.log('🧹 Clearing sample data...');
    
    const teams = await DatabaseService.getTeamsByUser(userId);
    
    for (const team of teams) {
      const projects = await DatabaseService.getProjectsByTeam(team.id, userId);
      
      for (const project of projects) {
        const campaigns = await DatabaseService.getCampaignsByProject(project.id, userId);
        
        for (const campaign of campaigns) {
          // Delete scheduled posts first
          const posts = await DatabaseService.getScheduledPostsByCampaign(campaign.id);
          for (const post of posts) {
            await DatabaseService.deleteScheduledPost(post.id);
          }
          
          // Delete campaign
          await DatabaseService.deleteCampaign(campaign.id);
        }
        
        // Delete project
        await DatabaseService.deleteProject(project.id);
      }
      
      // Delete team
      await DatabaseService.deleteTeam(team.id);
    }
    
    console.log('✅ Sample data cleared successfully!');
  } catch (error) {
    console.error('❌ Error clearing sample data:', error);
    throw error;
  }
}
