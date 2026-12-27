import { getCurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { notFound, redirect } from "next/navigation";
import { KanbanBoard } from "@/components/issues/kanban-board";
import { OnboardingTour } from "@/components/onboarding/onboarding-tour";
import { ISSUE_STATUSES } from "@/lib/constants";
import type { ProjectRole } from "@prisma/client";

interface BoardPageProps {
  params: Promise<{
    orgSlug: string;
    workspaceSlug: string;
    projectKey: string;
  }>;
}

export default async function ProjectBoardPage({ params }: BoardPageProps) {
  const { orgSlug, workspaceSlug, projectKey } = await params;

  // Auth + project data are independent — fire in parallel (one remote DB round-trip, not serial)
  const [user, project] = await Promise.all([
    getCurrentUser(),
    prisma.project.findFirst({
      where: {
        key: projectKey.toUpperCase(),
        workspace: {
          slug: workspaceSlug,
          organization: { slug: orgSlug },
        },
      },
      include: {
        issues: {
          include: {
            assignee: { select: { id: true, name: true, image: true, email: true } },
            gitLinks: {
              select: { id: true, type: true, status: true, refNumber: true, title: true, url: true },
            },
            _count: { select: { comments: true, attachments: true } },
          },
          orderBy: { order: "asc" },
        },
        banners: {
          select: { id: true, imageUrl: true },
          orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        },
        members: {
          select: { userId: true, role: true },
        },
        repository: true,
      },
    }),
  ]);

  if (!user) redirect("/login");

  if (!project) {
    notFound();
  }

  // Compute user's role in memory from cached workspaceMembers + project.members (0 extra DB queries)
  const wsMembership = user.workspaceMembers.find(
    (wm) => wm.workspaceId === project.workspaceId
  );
  const projectMember = project.members.find((m) => m.userId === user.id);

  let userRole: ProjectRole = "VIEWER";
  if (wsMembership?.role === "OWNER" || wsMembership?.role === "ADMIN") {
    userRole = "OWNER";
  } else if (projectMember) {
    userRole = projectMember.role;
  } else if (wsMembership && !project.isPrivate) {
    userRole = wsMembership.role === "VIEWER" ? "VIEWER" : "EDITOR";
  }

  const [columns, repo] = [await getBoardColumns(project.id), project.repository];

  return (
    <div className="flex h-full flex-col">
      <OnboardingTour tourId="board" />
      <KanbanBoard
        projectId={project.id}
        projectKey={project.key}
        projectName={project.name}
        orgSlug={orgSlug}
        workspaceSlug={workspaceSlug}
        userRole={userRole}
        currentUserId={user.id}
        initialColumns={columns}
        initialIssues={project.issues}
        banners={project.banners}
        initialRepository={
          repo
            ? {
                id: repo.id,
                projectId: repo.projectId,
                repoUrl: repo.repoUrl,
                repoOwner: repo.repoOwner,
                repoName: repo.repoName,
                defaultBranch: repo.defaultBranch,
                hasToken: !!repo.accessToken,
                maskedToken: repo.accessToken
                  ? `${repo.accessToken.slice(0, 4)}••••${repo.accessToken.slice(-4)}`
                  : null,
                aiScanEnabled: repo.aiScanEnabled,
                cronSchedule: repo.cronSchedule,
                lastScannedAt: repo.lastScannedAt,
                status: repo.status,
              }
            : null
        }
      />
    </div>
  );
}

async function getBoardColumns(projectId: string) {
  let columns = await prisma.boardColumn.findMany({
    where: { projectId },
    orderBy: { order: "asc" },
  });

  if (columns.length === 0) {
    await prisma.boardColumn.createMany({
      data: ISSUE_STATUSES.map((status, index) => ({
        projectId,
        name: status.label,
        key: status.id,
        color: "#737373",
        order: index * 1000,
      })),
      skipDuplicates: true,
    });

    columns = await prisma.boardColumn.findMany({
      where: { projectId },
      orderBy: { order: "asc" },
    });
  }

  return columns;
}
