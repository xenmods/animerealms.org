import NextAuth from "next-auth";
import clientPromise from "@/lib/db";
import { setDesktopSession } from "@/lib/desktop-auth-sync";

export const { handlers, signIn, signOut, auth } = NextAuth({
  trustHost: true,
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || "animerealms-desktop-app-secret-key-39282",
  providers: [

    {
      id: "anilist",
      name: "AniList",
      type: "oauth",
      clientId: process.env.ANILIST_ID || "21642",
      clientSecret: process.env.ANILIST_SECRET || "Nwc8PwjbZ4AUltCaLOxC4dQs8TbwXA5M5vpd0jmz",
      token: "https://anilist.co/api/v2/oauth/token",
      client: {
        token_endpoint_auth_method: "client_secret_post",
      },
      checks: [],

      authorization: {
        url: "https://anilist.co/api/v2/oauth/authorize",
        params: {
          scope: "",
          response_type: "code",
          client_id: process.env.ANILIST_ID || "21642",
        },
      },
      userinfo: {
        url: "https://graphql.anilist.co",
        async request(context) {
          try {
            const res = await fetch("https://graphql.anilist.co", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${context.tokens.access_token}`,
              },
              body: JSON.stringify({
                query: `
                query {
                  Viewer {
                    id
                    name
                    avatar {
                      large
                      medium
                    }
                    bannerImage
                    mediaListOptions {
                      animeList {
                        customLists
                      }
                    }
                  }
                }
              `,
              }),
            });

            const json = await res.json().catch(() => ({}));
            const viewer = json?.data?.Viewer;
            if (!viewer) {
              throw new Error("Failed to fetch Viewer from AniList GraphQL");
            }

            const rawLists = viewer?.mediaListOptions?.animeList?.customLists;
            let custLists: string[] = Array.isArray(rawLists) ? [...rawLists] : [];

            if (!custLists.includes("Watched using Realms")) {
              custLists.push("Watched using Realms");
              try {
                const fetchGraphQL = async (
                  query: string,
                  variables: { lists: any }
                ) => {
                  const response = await fetch("https://graphql.anilist.co/", {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      ...(context.tokens.access_token && {
                        Authorization: `Bearer ${context.tokens.access_token}`,
                      }),
                    },
                    body: JSON.stringify({ query, variables }),
                  });
                  return response.json();
                };

                const customLists = async (lists: any) => {
                  const setList = `
                      mutation($lists: [String]){
                        UpdateUser(animeListOptions: { customLists: $lists }){
                          id
                        }
                      }
                    `;
                  const data = await fetchGraphQL(setList, { lists });
                  return data;
                };

                await customLists(custLists);
              } catch (mutationErr) {
                console.warn("Could not update custom lists on AniList:", mutationErr);
              }
            }

            // get currently watching list safely
            let currentAnime = null;
            try {
              const animeListRes = await fetch("https://graphql.anilist.co", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${context.tokens.access_token}`,
                },
                body: JSON.stringify({
                  query: `
                  query {
                    Page(page: 1, perPage: 1) {
                      mediaList(userId: ${viewer.id}, type: ANIME, status: CURRENT) {
                        media {
                          id
                          title {
                            romaji
                          }
                        }
                      }
                    }
                  }
                `,
                }),
              });
              const animeListJson = await animeListRes.json().catch(() => ({}));
              currentAnime = animeListJson?.data?.Page?.mediaList?.[0]?.media || null;
            } catch (listErr) {
              console.warn("Could not fetch current anime list from AniList:", listErr);
            }

            return {
              token: context.tokens.access_token,
              name: viewer.name,
              sub: viewer.id,
              image: viewer.avatar,
              list: [
                ...custLists,
                ...(currentAnime ? [currentAnime] : []),
              ],
            };
          } catch (error) {
            console.error("Error in AniList userinfo request:", error);
            return {
              token: context.tokens.access_token,
              name: "AniList User",
              sub: "anilist_user",
              image: { large: "", medium: "" },
              list: [],
            };
          }
        },
      },
      profile(profile) {
        return {
          token: profile.token,
          id: profile.sub,
          provider: "anilist",
          name: profile?.name,
          image: profile.image,
          list: profile?.list,
          version: "1.0.1",
        };
      },
    },

  ],
  session: {
    //Sets the session to use JSON Web Token
    strategy: "jwt",
  },
  callbacks: {
    async redirect({ url, baseUrl }) {
      if (
        url.includes("signout") ||
        url.includes("sign-out") ||
        url.includes("logout")
      ) {
        return `${baseUrl}/en`;
      }

      const isDesktop =
        process.env.IS_DESKTOP === "true" ||
        baseUrl.includes("localhost") ||
        baseUrl.includes("127.0.0.1");

      if (isDesktop) {
        if (
          url === baseUrl ||
          url === "/" ||
          url === `${baseUrl}/` ||
          url === `${baseUrl}/en` ||
          url.includes("/callback") ||
          url.includes("/login")
        ) {
          return `${baseUrl}/en/auth/success`;
        }
      }

      if (
        url === baseUrl ||
        url === "/" ||
        url === `${baseUrl}/` ||
        url === `${baseUrl}/en`
      ) {
        return `${baseUrl}/en`;
      }
      if (url.startsWith("/")) return `${baseUrl}${url}`;
      if (new URL(url).origin === baseUrl) return url;
      return `${baseUrl}/en`;
    },

    async jwt({ token, user }) {
      if (user) {
        setDesktopSession({
          user,
          token: (user as any)?.token || (token as any)?.token,
        });
      }
      return { ...token, ...user };
    },
    async session({ session, token, user }) {
      session.user = token;
      return session;
    },
    async signIn({ user }) {
      try {
        setDesktopSession({
          user,
          token: (user as any)?.token,
        });

        const client = await clientPromise;
        const db = client.db("animerealms_v2");
        const usersCollection = db.collection("users");

        await usersCollection.updateOne(
          { _id: user.name },
          { $setOnInsert: { _id: user.name } },
          { upsert: true }
        );
      } catch (error) {
        console.error("Error in signIn callback:", error);
      }
      return true;
    },
  },
});
