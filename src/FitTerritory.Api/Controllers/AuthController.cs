using FitTerritory.Application.Dtos.Auth;
using FitTerritory.Application.Interfaces;
using FitTerritory.Api.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
    private readonly IAuthService _auth;

    public AuthController(IAuthService auth) => _auth = auth;

    [HttpPost("register")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> Register(RegisterRequest request)
        => Ok(await _auth.RegisterAsync(request));

    [HttpPost("login")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> Login(LoginRequest request)
        => Ok(await _auth.LoginAsync(request));

    [Authorize]
    [HttpGet("me")]
    public async Task<IActionResult> Me([FromQuery] int utcOffsetMinutes = 0)
        => Ok(await _auth.GetProfileAsync(User.GetUserId(), utcOffsetMinutes));

    [Authorize]
    [HttpPut("profile")]
    public async Task<IActionResult> UpdateProfile(UpdateProfileRequest request)
        => Ok(await _auth.UpdateProfileAsync(User.GetUserId(), request));

    [Authorize]
    [HttpPut("device-token")]
    public async Task<IActionResult> DeviceToken(DeviceTokenRequest request)
    {
        await _auth.UpdateDeviceTokenAsync(User.GetUserId(), request.DeviceToken);
        return NoContent();
    }
}
