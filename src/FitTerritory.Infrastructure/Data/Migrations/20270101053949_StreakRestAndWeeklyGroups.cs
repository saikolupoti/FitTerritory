using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FitTerritory.Infrastructure.Data.Migrations
{
    /// <inheritdoc />
    public partial class StreakRestAndWeeklyGroups : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "BestStreak",
                table: "Users",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            // The longest streak was not kept before; the latest one is the best that is known.
            migrationBuilder.Sql("UPDATE \"Users\" SET \"BestStreak\" = \"StreakCount\"");

            migrationBuilder.AddColumn<DateOnly>(
                name: "LastRestDay",
                table: "Users",
                type: "date",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "WeeklyScores",
                columns: table => new
                {
                    UserId = table.Column<Guid>(type: "uuid", nullable: false),
                    WeekStart = table.Column<DateOnly>(type: "date", nullable: false),
                    GroupNumber = table.Column<int>(type: "integer", nullable: false),
                    Points = table.Column<int>(type: "integer", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WeeklyScores", x => new { x.UserId, x.WeekStart });
                    table.ForeignKey(
                        name: "FK_WeeklyScores_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            // Only this app reads the table; keep it out of reach of any auto-generated database API.
            migrationBuilder.Sql("ALTER TABLE \"WeeklyScores\" ENABLE ROW LEVEL SECURITY");

            migrationBuilder.CreateIndex(
                name: "IX_WeeklyScores_WeekStart_GroupNumber",
                table: "WeeklyScores",
                columns: new[] { "WeekStart", "GroupNumber" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "WeeklyScores");

            migrationBuilder.DropColumn(
                name: "BestStreak",
                table: "Users");

            migrationBuilder.DropColumn(
                name: "LastRestDay",
                table: "Users");
        }
    }
}
